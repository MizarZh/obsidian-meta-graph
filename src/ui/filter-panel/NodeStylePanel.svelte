<script lang="ts">
	import ToggleSetting from '@/ui/settings/fields/ToggleSetting.svelte';
	import SliderSetting from '@/ui/settings/fields/SliderSetting.svelte';
	import DropdownSetting from '@/ui/settings/fields/DropdownSetting.svelte';
	import { tick } from 'svelte';
	import type { App } from 'obsidian';
	import SettingsSection from '@/ui/settings/SettingsSection.svelte';
	import StyleRuleCard from '@/ui/filter-panel/StyleRuleCard.svelte';
	import TextSetting from '@/ui/settings/fields/TextSetting.svelte';
	import {
		styleRuleCondition,
		styleRuleCaption,
	} from '@/ui/filter/style-rule-caption';
	import {
		planStyleRuleDrop,
		styleRuleDropZone,
	} from '@/ui/filter/style-rule-drop';
	import NodeVisualSettings, {
		type NodeVisualValue,
	} from '@/ui/settings/style/NodeVisualSettings.svelte';
	import NodeConditionRow from '@/ui/filter/NodeConditionRow.svelte';
	import ObsidianButton from '@/ui/obsidian/ObsidianButton.svelte';
	import {
		getDefaultNodeStyleOperator,
		getNodeStyleFieldOptions,
		getNodeStyleFieldType,
		getNodeStyleOperatorOptions,
		getNodeValueOptions as resolveNodeValueOptions,
		type SuggestionOption,
	} from '@/ui/filter-config';
	import type {
		ChartGroupDefinition,
		DefaultNodeStyle,
		NodeBadgeSettings,
		NodeFilterField,
		NodeFilterOperator,
		NodeShape,
		NodeStyleField,
		NodeStyleRule,
	} from '@/core/types';
	import { createRuleId } from '@/core/rule-id';
	import {
		activeNodeStyleValue as resolveActiveNodeStyleValue,
		canMoveRule,
		createNodeStyleRule,
		hasStyleOverride,
		moveRule,
		patchRule,
		removeRule,
		type StyleRuleScope,
	} from '@/ui/filter/filter-style-rules';
	import { BUILT_IN_DEFAULT_UNRESOLVED_NODE_STYLE } from '@/workspace/meta-graph-model';

	const NODE_STYLE_SECTIONS = [
		{ scope: 'global', title: 'Global note rules' },
		{ scope: 'current', title: 'Chart note rules' },
	] as const;
	type NodeConditionField = NodeFilterField | NodeStyleField;

	let {
		app,
		nodeBadges,
		onNodeBadges,
		styleEditorRequest,
		folders,
		tags,
		metadataFieldSuggestions,
		metadataFieldTypes,
		metadataFieldValueSuggestions,
		filePathSuggestions,
		groups,
		defaultNodeStyle,
		globalNodeStyleRules,
		nodeStyleOverrides,
		unresolvedNodeStyleOverrides,
		nodeStyleRules,
		showUnresolvedLinks,
		onDefaultNodeStyle,
		onGlobalNodeStyleRulesChange,
		onNodeStyleOverrides,
		onUnresolvedNodeStyleOverrides,
		onNodeStyleRulesChange,
		onMoveNodeStyleRule,
	}: {
		app: App;
		nodeBadges: NodeBadgeSettings;
		onNodeBadges: (value: NodeBadgeSettings) => void;
		styleEditorRequest?: import('@/ui/workspace/current-style-target').StyleEditorRequest;
		folders: string[];
		tags: string[];
		metadataFieldSuggestions: string[];
		metadataFieldTypes: Record<string, string>;
		metadataFieldValueSuggestions: Record<string, string[]>;
		filePathSuggestions: string[];
		groups: ChartGroupDefinition[];
		defaultNodeStyle: Required<DefaultNodeStyle>;
		globalNodeStyleRules: NodeStyleRule[];
		nodeStyleOverrides: DefaultNodeStyle;
		unresolvedNodeStyleOverrides: DefaultNodeStyle;
		nodeStyleRules: NodeStyleRule[];
		showUnresolvedLinks: boolean;
		onDefaultNodeStyle: (style: Required<DefaultNodeStyle>) => void;
		onGlobalNodeStyleRulesChange: (rules: NodeStyleRule[]) => void;
		onNodeStyleOverrides: (style: DefaultNodeStyle) => void;
		onUnresolvedNodeStyleOverrides: (style: DefaultNodeStyle) => void;
		onNodeStyleRulesChange: (rules: NodeStyleRule[]) => void;
		onMoveNodeStyleRule: (id: string, targetScope: StyleRuleScope) => void;
	} = $props();

	let editingRule = $state('');
	let sourceLabel = $state<string | undefined>();
	function openEditor(key: string) {
		sourceLabel = undefined;
		editingRule = key;
	}
	let workspaceDefaultOpen = $state(true);
	const hasChartOverride = $derived(hasNodeOverride());
	$effect(() => {
		workspaceDefaultOpen = !hasChartOverride;
	});
	let styleHeader: HTMLElement;
	let handledRequest: typeof styleEditorRequest;
	$effect(() => {
		const request = styleEditorRequest;
		if (!request || request === handledRequest) return;
		handledRequest = request;
		editingRule =
			request.key === 'Chart overrides' ? 'chart-override' : request.key;
		sourceLabel = request.sourceLabel;
		if (request.key === 'workspace-default') workspaceDefaultOpen = true;
		chartOverridesOpen = true;
		ruleSectionsOpen = { global: true, current: true };
		unresolvedNodesOpen = true;
		let cancelled = false;
		void tick().then(() => {
			if (cancelled) return;
			const root = styleHeader?.parentElement;
			const target =
				root?.querySelector(
					'.knowledge-workspace-style-rule-card.active',
				) ??
				Array.from(root?.querySelectorAll('h4') ?? [])
					.find((heading) => heading.textContent === request.key)
					?.closest('section');
			target?.scrollIntoView({ block: 'nearest' });
		});
		return () => {
			cancelled = true;
		};
	});
	const dragScopePrefix = createRuleId();
	function dropStyleRule(
		payload: string,
		scope: StyleRuleScope,
		targetId?: string,
		after = true,
	) {
		const plan = planStyleRuleDrop(
			getNodeRules('global'),
			getNodeRules('current'),
			payload,
			scope,
			targetId,
			after,
		);
		if (!plan) return;
		if (plan.transferred) onMoveNodeStyleRule(plan.id, scope);
		updateNodeRules(scope, plan.rules);
		ruleSectionsOpen[scope] = true;
		if (editingRule === `${plan.sourceScope}:${plan.id}`)
			editingRule = `${scope}:${plan.id}`;
	}
	let chartOverridesOpen = $state(true);
	let unresolvedNodesOpen = $state(true);
	let ruleSectionsOpen = $state<Record<StyleRuleScope, boolean>>({
		global: true,
		current: true,
	});
	let nodeStyleFieldOptions = $derived(
		getNodeStyleFieldOptions(metadataFieldSuggestions, metadataFieldTypes),
	);

	$effect(() => {
		const firstGroupId = groups[0]?.id;
		if (!firstGroupId) {
			return;
		}
		autofillEmptyGroupRuleValues(
			'global',
			globalNodeStyleRules,
			firstGroupId,
		);
		autofillEmptyGroupRuleValues('current', nodeStyleRules, firstGroupId);
	});

	function addNodeRule(scope: 'global' | 'current'): void {
		const rule = createNodeStyleRule(createRuleId());
		updateNodeRules(scope, [...getNodeRules(scope), rule]);
		ruleSectionsOpen[scope] = true;
		openEditor(`${scope}:${rule.id}`);
	}

	function updateNodeRule(
		scope: 'global' | 'current',
		id: string,
		patch: Partial<NodeStyleRule>,
	): void {
		updateNodeRules(scope, patchRule(getNodeRules(scope), id, patch));
	}

	function updateNodeRuleField(
		scope: 'global' | 'current',
		id: string,
		field: NodeStyleField,
	): void {
		const patch: Partial<NodeStyleRule> = {
			field,
			operator: getDefaultNodeStyleOperator(field, metadataFieldTypes),
			value: '',
		};
		if (field === 'group') {
			patch.value = groups[0]?.id ?? '';
		}
		updateNodeRule(scope, id, patch);
	}

	function updateNodeRules(
		scope: 'global' | 'current',
		rules: NodeStyleRule[],
	): void {
		if (scope === 'global') {
			onGlobalNodeStyleRulesChange(rules);
		} else {
			onNodeStyleRulesChange(rules);
		}
	}

	function autofillEmptyGroupRuleValues(
		scope: 'global' | 'current',
		rules: NodeStyleRule[],
		groupId: string,
	): void {
		const nextRules = rules.map((rule) =>
			rule.field === 'group' && !rule.value.trim()
				? { ...rule, value: groupId }
				: rule,
		);
		if (
			nextRules !== rules &&
			nextRules.some((rule, index) => rule !== rules[index])
		) {
			updateNodeRules(scope, nextRules);
		}
	}

	function getNodeRules(scope: 'global' | 'current'): NodeStyleRule[] {
		return scope === 'global' ? globalNodeStyleRules : nodeStyleRules;
	}

	function moveNodeRule(
		scope: StyleRuleScope,
		id: string,
		direction: -1 | 1,
	): void {
		updateNodeRules(scope, moveRule(getNodeRules(scope), id, direction));
	}

	function moveNodeRuleToScope(scope: StyleRuleScope, id: string): void {
		onMoveNodeStyleRule(id, scope === 'global' ? 'current' : 'global');
	}

	function updateDefaultNodeStyle(patch: Partial<DefaultNodeStyle>): void {
		onDefaultNodeStyle({ ...defaultNodeStyle, ...patch });
	}

	function updateNodeOverride(patch: Partial<DefaultNodeStyle>): void {
		onNodeStyleOverrides({ ...nodeStyleOverrides, ...patch });
	}

	function updateUnresolvedNodeOverride(
		patch: Partial<DefaultNodeStyle>,
	): void {
		onUnresolvedNodeStyleOverrides({
			...unresolvedNodeStyleOverrides,
			...patch,
		});
	}

	function addNodeOverride(): void {
		chartOverridesOpen = true;
		workspaceDefaultOpen = false;
		openEditor('chart-override');
		onNodeStyleOverrides({ ...defaultNodeStyle });
	}

	function clearNodeOverride(): void {
		if (editingRule === 'chart-override') editingRule = '';
		onNodeStyleOverrides({});
	}

	function clearUnresolvedNodeOverride(): void {
		onUnresolvedNodeStyleOverrides({});
	}

	function activeNodeStyleValue(
		field: keyof DefaultNodeStyle,
	): string | number | NodeShape | undefined {
		return resolveActiveNodeStyleValue(
			nodeStyleOverrides,
			defaultNodeStyle,
			field,
		);
	}

	function activeNodeVisualValue(): NodeVisualValue {
		return {
			color: String(activeNodeStyleValue('color')),
			size: Number(activeNodeStyleValue('size')),
			opacity: Number(activeNodeStyleValue('opacity')),
			shape: activeNodeStyleValue('shape') as NodeShape,
		};
	}

	function hasNodeOverride(): boolean {
		return hasStyleOverride(nodeStyleOverrides);
	}

	function activeUnresolvedNodeStyleValue(
		field: keyof DefaultNodeStyle,
	): string | number | NodeShape | undefined {
		return (
			unresolvedNodeStyleOverrides[field] ??
			BUILT_IN_DEFAULT_UNRESOLVED_NODE_STYLE[field]
		);
	}

	function activeUnresolvedNodeVisualValue(): NodeVisualValue {
		return {
			color: String(activeUnresolvedNodeStyleValue('color')),
			size: Number(activeUnresolvedNodeStyleValue('size')),
			opacity: Number(activeUnresolvedNodeStyleValue('opacity')),
			shape: activeUnresolvedNodeStyleValue('shape') as NodeShape,
		};
	}

	function hasUnresolvedNodeOverride(): boolean {
		return hasStyleOverride(unresolvedNodeStyleOverrides);
	}

	function removeNodeRule(scope: 'global' | 'current', id: string): void {
		updateNodeRules(scope, removeRule(getNodeRules(scope), id));
	}

	function getNodeValueOptions(
		field: NodeFilterField | NodeStyleField,
		operator?: NodeFilterOperator,
	): SuggestionOption[] {
		return resolveNodeValueOptions(field, operator, {
			folders,
			tags,
			metadataFieldSuggestions,
			metadataFieldTypes,
			metadataFieldValueSuggestions,
			filePathSuggestions,
		});
	}

	function getGroupRuleOptions(value: string): Array<{
		value: string;
		label: string;
		detail?: string;
		searchText?: string;
	}> {
		const options = groups.map((group) => ({
			value: group.id,
			label: group.name || group.id,
			detail:
				group.name && group.name !== group.id ? group.id : undefined,
			searchText: `${group.name} ${group.id}`,
		}));
		if (value && !options.some((option) => option.value === value)) {
			return [
				{ value, label: `${value} (missing)`, searchText: value },
				...options,
			];
		}
		return options.length > 0
			? options
			: [{ value: '', label: 'No groups' }];
	}

	function getNodeStyleOperatorOptionsForField(
		field: NodeConditionField,
	): Array<{ value: NodeFilterOperator; label: string }> {
		return getNodeStyleOperatorOptions(
			field as NodeStyleField,
			metadataFieldTypes,
		);
	}

	function getDefaultNodeStyleOperatorForField(
		field: NodeConditionField,
	): NodeFilterOperator {
		return getDefaultNodeStyleOperator(
			field as NodeStyleField,
			metadataFieldTypes,
		);
	}

	function getNodeStyleFieldTypeForField(field: NodeConditionField): string {
		return getNodeStyleFieldType(
			field as NodeStyleField,
			metadataFieldTypes,
		);
	}

	function getNodeStyleValueOptions(
		field: NodeConditionField,
		operator: NodeFilterOperator | undefined,
	): SuggestionOption[] {
		if (field === 'group') {
			return getGroupRuleOptions('');
		}
		return getNodeValueOptions(
			field as NodeFilterField | NodeStyleField,
			operator,
		);
	}
</script>

<section bind:this={styleHeader}>
	<header><h3>Notes</h3></header>
</section>
<SettingsSection title="Node badges">
	<ToggleSetting
		label="Show badges"
		value={nodeBadges.enabled}
		onChange={(enabled) => onNodeBadges({ ...nodeBadges, enabled })}
	/>
	<SliderSetting
		label="Size"
		value={nodeBadges.scale}
		min={0.25}
		max={2}
		step={0.05}
		format={(value) => `${Math.round(value * 100)}%`}
		disabled={!nodeBadges.enabled}
		onChange={(scale) => onNodeBadges({ ...nodeBadges, scale })}
	/>
	<DropdownSetting
		label="Position"
		value={nodeBadges.position}
		options={[
			{ value: 'top-right', label: 'Top right' },
			{ value: 'top-left', label: 'Top left' },
			{ value: 'bottom-right', label: 'Bottom right' },
			{ value: 'bottom-left', label: 'Bottom left' },
		]}
		disabled={!nodeBadges.enabled}
		onChange={(position) =>
			onNodeBadges({
				...nodeBadges,
				position: position as NodeBadgeSettings['position'],
			})}
	/>
</SettingsSection>
<SettingsSection title="Workspace default" bind:open={workspaceDefaultOpen}>
	<StyleRuleCard
		editorKind="Node style"
		{sourceLabel}
		title="Workspace default"
		impact="Workspace default for nodes; chart styles and rules may override it."
		summary={`${defaultNodeStyle.size}px · ${defaultNodeStyle.shape} · ${Math.round(defaultNodeStyle.opacity * 100)}%`}
		color={defaultNodeStyle.color}
		nodeShape={defaultNodeStyle.shape}
		open={editingRule === 'workspace-default'}
		onOpen={() => openEditor('workspace-default')}
		onClose={() => (editingRule = '')}
	>
		<div class="knowledge-workspace-rule">
			<NodeVisualSettings
				value={defaultNodeStyle}
				commitKey="node:workspace-default"
				onPatch={updateDefaultNodeStyle}
			/>
		</div>
	</StyleRuleCard>
</SettingsSection>
<SettingsSection title="Chart overrides" bind:open={chartOverridesOpen}>
	{#snippet actions()}
		{#if !hasNodeOverride()}
			<ObsidianButton
				class="knowledge-workspace-add-rule-button"
				ariaLabel="Add chart note override"
				icon="plus"
				onClick={addNodeOverride}
			/>
		{/if}
	{/snippet}
	{#if hasNodeOverride()}
		{@const visual = activeNodeVisualValue()}
		<StyleRuleCard
			editorKind="Node style"
			{sourceLabel}
			title="This chart"
			impact="Applies to nodes in this chart; matching rules may override it."
			summary={`${visual.size}px · ${visual.shape} · ${Math.round(visual.opacity * 100)}%`}
			nodeShape={visual.shape}
			color={visual.color}
			open={editingRule === 'chart-override'}
			onOpen={() => openEditor('chart-override')}
			onClose={() => (editingRule = '')}
		>
			<div class="knowledge-workspace-rule">
				<div class="knowledge-workspace-style-rule-header">
					<ObsidianButton
						class="knowledge-workspace-remove-rule-button"
						ariaLabel="Remove chart note override"
						tooltip="Remove chart override"
						icon="trash-2"
						onClick={clearNodeOverride}
					/>
				</div>
				<NodeVisualSettings
					value={activeNodeVisualValue()}
					commitKey="node:chart-override"
					onPatch={updateNodeOverride}
				/>
			</div>
		</StyleRuleCard>
	{/if}
</SettingsSection>
{#each NODE_STYLE_SECTIONS as section}
	<div
		use:styleRuleDropZone={{
			key: dragScopePrefix,
			onDrop: (payload) => dropStyleRule(payload, section.scope),
		}}
	>
		<SettingsSection
			title={section.title}
			bind:open={ruleSectionsOpen[section.scope]}
		>
			{#snippet actions()}
				<ObsidianButton
					class="knowledge-workspace-add-rule-button"
					ariaLabel="Add note style rule"
					icon="plus"
					onClick={() => addNodeRule(section.scope)}
				/>
			{/snippet}
			{#each getNodeRules(section.scope) as rule (rule.id)}
				{@const operator =
					rule.operator ??
					getDefaultNodeStyleOperatorForField(rule.field)}
				{@const condition =
					rule.field === 'all'
						? 'All nodes'
						: styleRuleCondition(
								nodeStyleFieldOptions.find(
									(option) => option.value === rule.field,
								)?.label ?? rule.field,
								getNodeStyleOperatorOptionsForField(
									rule.field,
								).find((option) => option.value === operator)
									?.label ?? operator,
								rule.field === 'group'
									? (groups.find(
											(group) => group.id === rule.value,
										)?.name ?? rule.value)
									: rule.value,
							)}
				{@const caption = styleRuleCaption(
					rule.name,
					condition,
					`${rule.size}px · ${Math.round((rule.opacity ?? 1) * 100)}%`,
				)}
				<StyleRuleCard
					editorKind="Node style"
					{sourceLabel}
					title={caption.title}
					impact={section.scope === 'global'
						? 'Shared rule for matching nodes across charts.'
						: 'Shared rule for matching nodes in this chart.'}
					summary={caption.summary}
					color={rule.color}
					nodeShape={rule.shape ?? 'circle'}
					open={editingRule === `${section.scope}:${rule.id}`}
					onOpen={() => openEditor(`${section.scope}:${rule.id}`)}
					onClose={() => (editingRule = '')}
					ruleId={`${section.scope}:${rule.id}`}
					dragScope={dragScopePrefix}
					canMoveUp={canMoveRule(
						getNodeRules(section.scope),
						rule.id,
						-1,
					)}
					canMoveDown={canMoveRule(
						getNodeRules(section.scope),
						rule.id,
						1,
					)}
					onMoveUp={() => moveNodeRule(section.scope, rule.id, -1)}
					onMoveDown={() => moveNodeRule(section.scope, rule.id, 1)}
					onDropRule={(payload, after) =>
						dropStyleRule(payload, section.scope, rule.id, after)}
				>
					<div class="knowledge-workspace-rule">
						<div class="knowledge-workspace-style-rule-header">
							<TextSetting
								label="Name"
								value={rule.name ?? ''}
								placeholder={condition}
								onChange={(name) =>
									updateNodeRule(section.scope, rule.id, {
										name: name.trim() || undefined,
									})}
							/>
							<div class="knowledge-workspace-style-rule-actions">
								<ObsidianButton
									class="knowledge-workspace-move-rule-button"
									ariaLabel={section.scope === 'global'
										? 'Move to chart note rules'
										: 'Move to global note rules'}
									tooltip={section.scope === 'global'
										? 'Move to chart note rules'
										: 'Move to global note rules'}
									icon={section.scope === 'global'
										? 'layout-dashboard'
										: 'globe'}
									onClick={() =>
										moveNodeRuleToScope(
											section.scope,
											rule.id,
										)}
								/>
								<ObsidianButton
									class="knowledge-workspace-remove-rule-button"
									ariaLabel="Remove note style rule"
									icon="trash-2"
									onClick={() =>
										removeNodeRule(section.scope, rule.id)}
								/>
							</div>
						</div>
						<NodeConditionRow
							{app}
							class="style-condition"
							field={rule.field}
							operator={rule.operator}
							value={rule.value}
							fieldOptions={nodeStyleFieldOptions}
							getOperatorOptions={getNodeStyleOperatorOptionsForField}
							getDefaultOperator={getDefaultNodeStyleOperatorForField}
							getFieldType={getNodeStyleFieldTypeForField}
							getValueOptions={getNodeStyleValueOptions}
							onFieldChange={(value) =>
								updateNodeRuleField(
									section.scope,
									rule.id,
									value as NodeStyleField,
								)}
							onOperatorChange={(value) =>
								updateNodeRule(section.scope, rule.id, {
									operator: value,
								})}
							onValueChange={(value) =>
								updateNodeRule(section.scope, rule.id, {
									value,
								})}
						></NodeConditionRow>
						<NodeVisualSettings
							value={{
								color: rule.color,
								size: rule.size,
								opacity: rule.opacity ?? 1,
								shape: rule.shape ?? 'circle',
							}}
							commitKey={`node:${section.scope}:${rule.id}`}
							onPatch={(patch) =>
								updateNodeRule(section.scope, rule.id, patch)}
						/>
					</div>
				</StyleRuleCard>
			{/each}
		</SettingsSection>
	</div>
{/each}
{#if showUnresolvedLinks}
	<SettingsSection title="Unresolved nodes" bind:open={unresolvedNodesOpen}>
		{#snippet actions()}
			{#if hasUnresolvedNodeOverride()}
				<ObsidianButton
					class="knowledge-workspace-remove-rule-button"
					ariaLabel="Reset unresolved node style"
					icon="rotate-ccw"
					onClick={clearUnresolvedNodeOverride}
				/>
			{/if}
		{/snippet}
		<div class="knowledge-workspace-rule">
			<NodeVisualSettings
				value={activeUnresolvedNodeVisualValue()}
				commitKey="node:unresolved"
				onPatch={updateUnresolvedNodeOverride}
			/>
		</div>
	</SettingsSection>
{/if}
