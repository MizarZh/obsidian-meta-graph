<script lang="ts">
	import ToggleSetting from '@/ui/settings/fields/ToggleSetting.svelte';
	import SliderSetting from '@/ui/settings/fields/SliderSetting.svelte';
	import DropdownSetting from '@/ui/settings/fields/DropdownSetting.svelte';
	import type { App } from 'obsidian';
	import SettingsSection from '@/ui/settings/SettingsSection.svelte';
	import StyleRuleCard from '@/ui/filter-panel/StyleRuleCard.svelte';
	import StyleRuleSections from '@/ui/filter-panel/StyleRuleSections.svelte';
	import {
		createStyleRuleEditor,
		initialStyleEditorState,
	} from '@/ui/filter/style-rule-editor';
	import { styleRuleCondition } from '@/ui/filter/style-rule-caption';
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
	import {
		activeNodeStyleValue as resolveActiveNodeStyleValue,
		createNodeStyleRule,
		hasStyleOverride,
		type StyleRuleScope,
	} from '@/ui/filter/filter-style-rules';
	import { BUILT_IN_DEFAULT_UNRESOLVED_NODE_STYLE } from '@/workspace/meta-graph-model';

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

	const editorState = $state(initialStyleEditorState());
	const editor = createStyleRuleEditor<NodeStyleRule>(editorState, {
		read: (scope) =>
			scope === 'global' ? globalNodeStyleRules : nodeStyleRules,
		write: (scope, rules) =>
			scope === 'global'
				? onGlobalNodeStyleRulesChange(rules)
				: onNodeStyleRulesChange(rules),
		transfer: (id, scope) => onMoveNodeStyleRule(id, scope),
		create: createNodeStyleRule,
	});
	let styleHeader: HTMLElement;
	let unresolvedNodesOpen = $state(true);

	const hasChartOverride = $derived(hasNodeOverride());
	$effect(() => {
		editorState.workspaceDefaultOpen = !hasChartOverride;
	});
	$effect(() =>
		editor.handleRequest(
			styleEditorRequest,
			() => styleHeader,
			() => {
				unresolvedNodesOpen = true;
			},
		),
	);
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
		editor.patch(scope, id, patch);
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
			editor.write(scope, nextRules);
		}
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
		editorState.chartOverridesOpen = true;
		editorState.workspaceDefaultOpen = false;
		editor.open('chart-override');
		onNodeStyleOverrides({ ...defaultNodeStyle });
	}

	function clearNodeOverride(): void {
		if (editorState.key === 'chart-override') editorState.key = '';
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
	function describeRule(rule: NodeStyleRule) {
		const operator =
			rule.operator ?? getDefaultNodeStyleOperatorForField(rule.field);
		return rule.field === 'all'
			? 'All nodes'
			: styleRuleCondition(
					nodeStyleFieldOptions.find(
						(option) => option.value === rule.field,
					)?.label ?? rule.field,
					getNodeStyleOperatorOptionsForField(rule.field).find(
						(option) => option.value === operator,
					)?.label ?? operator,
					rule.field === 'group'
						? (groups.find((group) => group.id === rule.value)
								?.name ?? rule.value)
						: rule.value,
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
<SettingsSection
	title="Workspace default"
	bind:open={editorState.workspaceDefaultOpen}
>
	<StyleRuleCard
		editorKind="Node style"
		sourceLabel={editorState.sourceLabel}
		title="Workspace default"
		impact="Workspace default for nodes; chart styles and rules may override it."
		summary={`${defaultNodeStyle.size}px · ${defaultNodeStyle.shape} · ${Math.round(defaultNodeStyle.opacity * 100)}%`}
		color={defaultNodeStyle.color}
		nodeShape={defaultNodeStyle.shape}
		open={editorState.key === 'workspace-default'}
		onOpen={() => editor.open('workspace-default')}
		onClose={() => editor.open('')}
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
<SettingsSection
	title="Chart overrides"
	bind:open={editorState.chartOverridesOpen}
>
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
			sourceLabel={editorState.sourceLabel}
			title="This chart"
			impact="Applies to nodes in this chart; matching rules may override it."
			summary={`${visual.size}px · ${visual.shape} · ${Math.round(visual.opacity * 100)}%`}
			nodeShape={visual.shape}
			color={visual.color}
			open={editorState.key === 'chart-override'}
			onOpen={() => editor.open('chart-override')}
			onClose={() => editor.open('')}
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
<StyleRuleSections {editor} kind="note" describe={describeRule}>
	{#snippet children(rule, scope)}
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
				updateNodeRuleField(scope, rule.id, value as NodeStyleField)}
			onOperatorChange={(value) =>
				editor.patch(scope, rule.id, {
					operator: value,
				})}
			onValueChange={(value) =>
				editor.patch(scope, rule.id, {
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
			commitKey={`node:${scope}:${rule.id}`}
			onPatch={(patch) => editor.patch(scope, rule.id, patch)}
		/>
	{/snippet}
</StyleRuleSections>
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
