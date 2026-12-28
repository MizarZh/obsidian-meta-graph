<script lang="ts">
	import ToggleSetting from '@/ui/settings/fields/ToggleSetting.svelte';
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
	import LinkVisualSettings, {
		type LinkVisualValue,
	} from '@/ui/settings/style/LinkVisualSettings.svelte';
	import LinkBehaviorSettings from '@/ui/settings/style/LinkBehaviorSettings.svelte';
	import ObsidianButton from '@/ui/obsidian/ObsidianButton.svelte';
	import ObsidianDropdown from '@/ui/obsidian/ObsidianDropdown.svelte';
	import ObsidianSuggestInput, {
		type SuggestionOption,
	} from '@/ui/obsidian/ObsidianSuggestInput.svelte';
	import ObsidianTextInput from '@/ui/obsidian/ObsidianTextInput.svelte';
	import PropertyPicker, {
		type PropertyPickerOption,
	} from '@/ui/PropertyPicker.svelte';
	import type {
		DefaultLinkStyle,
		LinkStyleField,
		LinkStyleRule,
		NodeFilterOperator,
	} from '@/core/types';
	import { createRuleId } from '@/core/rule-id';
	import {
		activeLinkLineStyle as resolveActiveLinkLineStyle,
		activeLinkArrowStyle as resolveActiveLinkArrowStyle,
		activeLinkStyleValue as resolveActiveLinkStyleValue,
		canMoveRule,
		createLinkStyleRule,
		hasStyleOverride,
		moveRule,
		patchRule,
		removeRule,
		type StyleRuleScope,
	} from '@/ui/filter/filter-style-rules';
	import { TEXT_FILTER_OPERATOR_OPTIONS } from '@/ui/filter-config';
	import {
		BUILT_IN_DEFAULT_PLAIN_LINK_STYLE,
		BUILT_IN_DEFAULT_UNRESOLVED_LINK_STYLE,
	} from '@/workspace/meta-graph-model';

	const LINK_STYLE_FIELD_OPTIONS = [
		{
			value: 'source-field',
			label: 'metadata',
			detail: 'source-field',
			icon: 'braces',
		},
	] satisfies PropertyPickerOption[];
	const LINK_STYLE_OPERATOR_OPTIONS = TEXT_FILTER_OPERATOR_OPTIONS as Array<{
		value: NodeFilterOperator;
		label: string;
	}>;
	const LINK_STYLE_SECTIONS = [
		{ scope: 'global', title: 'Global link rules' },
		{ scope: 'current', title: 'Chart link rules' },
	] as const;

	let {
		app,
		styleEditorRequest,
		metadataFieldSuggestions,
		defaultLinkStyle,
		globalLinkStyleRules,
		linkStyleOverrides,
		plainLinkStyleOverrides,
		unresolvedLinkStyleOverrides,
		linkStyleRules,
		showPlainLinks,
		showUnresolvedLinks,
		onVisibilityChange,
		onDefaultLinkStyle,
		onGlobalLinkStyleRulesChange,
		onLinkStyleOverrides,
		onPlainLinkStyleOverrides,
		onUnresolvedLinkStyleOverrides,
		onLinkStyleRulesChange,
		onMoveLinkStyleRule,
	}: {
		app: App;
		styleEditorRequest?: import('@/ui/workspace/current-style-target').StyleEditorRequest;
		metadataFieldSuggestions: string[];
		defaultLinkStyle: Required<DefaultLinkStyle>;
		globalLinkStyleRules: LinkStyleRule[];
		linkStyleOverrides: DefaultLinkStyle;
		plainLinkStyleOverrides: DefaultLinkStyle;
		unresolvedLinkStyleOverrides: DefaultLinkStyle;
		linkStyleRules: LinkStyleRule[];
		onVisibilityChange: (patch: {
			showPlainLinks?: boolean;
			showUnresolvedLinks?: boolean;
		}) => void;
		showPlainLinks: boolean;
		showUnresolvedLinks: boolean;
		onDefaultLinkStyle: (style: Required<DefaultLinkStyle>) => void;
		onGlobalLinkStyleRulesChange: (rules: LinkStyleRule[]) => void;
		onLinkStyleOverrides: (style: DefaultLinkStyle) => void;
		onPlainLinkStyleOverrides: (style: DefaultLinkStyle) => void;
		onUnresolvedLinkStyleOverrides: (style: DefaultLinkStyle) => void;
		onLinkStyleRulesChange: (rules: LinkStyleRule[]) => void;
		onMoveLinkStyleRule: (id: string, targetScope: StyleRuleScope) => void;
	} = $props();

	let editingRule = $state('');
	let workspaceDefaultOpen = $state(true);
	const hasChartOverride = $derived(hasLinkOverride());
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
		if (request.key === 'workspace-default') workspaceDefaultOpen = true;
		chartOverridesOpen = true;
		ruleSectionsOpen = { global: true, current: true };
		unresolvedLinksOpen = true;
		plainLinksOpen = true;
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
			getLinkRules('global'),
			getLinkRules('current'),
			payload,
			scope,
			targetId,
			after,
		);
		if (!plan) return;
		if (plan.transferred) onMoveLinkStyleRule(plan.id, scope);
		updateLinkRules(scope, plan.rules);
		ruleSectionsOpen[scope] = true;
		if (editingRule === `${plan.sourceScope}:${plan.id}`)
			editingRule = `${scope}:${plan.id}`;
	}
	let chartOverridesOpen = $state(true);
	let plainLinksOpen = $state(true);
	let unresolvedLinksOpen = $state(true);
	let ruleSectionsOpen = $state<Record<StyleRuleScope, boolean>>({
		global: true,
		current: true,
	});
	const metadataFieldOptions = $derived(
		metadataFieldSuggestions.map((field) => ({
			value: field,
			label: field,
			searchText: field,
		})),
	);

	function addLinkRule(scope: 'global' | 'current'): void {
		const rule = createLinkStyleRule(createRuleId());
		updateLinkRules(scope, [...getLinkRules(scope), rule]);
		ruleSectionsOpen[scope] = true;
		editingRule = `${scope}:${rule.id}`;
	}

	function updateLinkRule(
		scope: 'global' | 'current',
		id: string,
		patch: Partial<LinkStyleRule>,
	): void {
		updateLinkRules(scope, patchRule(getLinkRules(scope), id, patch));
	}

	function updateLinkRuleField(
		scope: 'global' | 'current',
		id: string,
		field: LinkStyleField,
	): void {
		updateLinkRule(scope, id, {
			field,
			operator: 'is',
			value: '',
		});
	}

	function updateLinkRules(
		scope: 'global' | 'current',
		rules: LinkStyleRule[],
	): void {
		if (scope === 'global') {
			onGlobalLinkStyleRulesChange(rules);
		} else {
			onLinkStyleRulesChange(rules);
		}
	}

	function getLinkRules(scope: 'global' | 'current'): LinkStyleRule[] {
		return scope === 'global' ? globalLinkStyleRules : linkStyleRules;
	}

	function moveLinkRule(
		scope: StyleRuleScope,
		id: string,
		direction: -1 | 1,
	): void {
		updateLinkRules(scope, moveRule(getLinkRules(scope), id, direction));
	}

	function moveLinkRuleToScope(scope: StyleRuleScope, id: string): void {
		onMoveLinkStyleRule(id, scope === 'global' ? 'current' : 'global');
	}

	function updateDefaultLinkStyle(patch: Partial<DefaultLinkStyle>): void {
		onDefaultLinkStyle({ ...defaultLinkStyle, ...patch });
	}

	function updateLinkOverride(patch: Partial<DefaultLinkStyle>): void {
		onLinkStyleOverrides({ ...linkStyleOverrides, ...patch });
	}

	function updatePlainLinkOverride(patch: Partial<DefaultLinkStyle>): void {
		onPlainLinkStyleOverrides({ ...plainLinkStyleOverrides, ...patch });
	}

	function updateUnresolvedLinkOverride(
		patch: Partial<DefaultLinkStyle>,
	): void {
		onUnresolvedLinkStyleOverrides({
			...unresolvedLinkStyleOverrides,
			...patch,
		});
	}

	function addLinkOverride(): void {
		chartOverridesOpen = true;
		workspaceDefaultOpen = false;
		editingRule = 'chart-override';
		onLinkStyleOverrides({ ...defaultLinkStyle });
	}

	function clearLinkOverride(): void {
		if (editingRule === 'chart-override') editingRule = '';
		onLinkStyleOverrides({});
	}

	function clearPlainLinkOverride(): void {
		onPlainLinkStyleOverrides({});
	}

	function clearUnresolvedLinkOverride(): void {
		onUnresolvedLinkStyleOverrides({});
	}

	function activeLinkStyleValue(
		field: keyof DefaultLinkStyle,
	): string | number | boolean {
		return resolveActiveLinkStyleValue(
			linkStyleOverrides,
			defaultLinkStyle,
			field,
		);
	}

	function activeLinkVisualValue(): LinkVisualValue {
		return {
			color: String(activeLinkStyleValue('color')),
			size: Number(activeLinkStyleValue('size')),
			opacity: Number(activeLinkStyleValue('opacity') ?? 1),
			lineStyle: resolveActiveLinkLineStyle(
				linkStyleOverrides,
				defaultLinkStyle,
			),
			arrowStyle: resolveActiveLinkArrowStyle(
				linkStyleOverrides,
				defaultLinkStyle,
			),
			arrowSize: Number(activeLinkStyleValue('arrowSize') ?? 1),
		};
	}

	function activeLinkLabel(): string {
		return String(activeLinkStyleValue('label'));
	}

	function activeLinkShowLabel(): boolean {
		return Boolean(activeLinkStyleValue('showLabel'));
	}

	function activeLinkHidden(): boolean {
		return Boolean(activeLinkStyleValue('hidden'));
	}

	function activePlainLinkStyleValue(
		field: keyof DefaultLinkStyle,
	): string | number | boolean {
		return (
			plainLinkStyleOverrides[field] ??
			BUILT_IN_DEFAULT_PLAIN_LINK_STYLE[field]
		);
	}

	function activePlainLinkVisualValue(): LinkVisualValue {
		return {
			color: String(activePlainLinkStyleValue('color')),
			size: Number(activePlainLinkStyleValue('size')),
			opacity: Number(activePlainLinkStyleValue('opacity') ?? 1),
			lineStyle: activePlainLinkStyleValue(
				'lineStyle',
			) as LinkVisualValue['lineStyle'],
			arrowStyle: (activePlainLinkStyleValue('arrowStyle') ??
				'filled') as LinkVisualValue['arrowStyle'],
			arrowSize: Number(activePlainLinkStyleValue('arrowSize') ?? 1),
		};
	}

	function activePlainLinkHidden(): boolean {
		return Boolean(activePlainLinkStyleValue('hidden'));
	}

	function activeUnresolvedLinkStyleValue(
		field: keyof DefaultLinkStyle,
	): string | number | boolean {
		return (
			unresolvedLinkStyleOverrides[field] ??
			BUILT_IN_DEFAULT_UNRESOLVED_LINK_STYLE[field]
		);
	}

	function activeUnresolvedLinkVisualValue(): LinkVisualValue {
		return {
			color: String(activeUnresolvedLinkStyleValue('color')),
			size: Number(activeUnresolvedLinkStyleValue('size')),
			opacity: Number(activeUnresolvedLinkStyleValue('opacity') ?? 1),
			lineStyle: activeUnresolvedLinkStyleValue(
				'lineStyle',
			) as LinkVisualValue['lineStyle'],
			arrowStyle: (activeUnresolvedLinkStyleValue('arrowStyle') ??
				'filled') as LinkVisualValue['arrowStyle'],
			arrowSize: Number(activeUnresolvedLinkStyleValue('arrowSize') ?? 1),
		};
	}

	function activeUnresolvedLinkHidden(): boolean {
		return Boolean(activeUnresolvedLinkStyleValue('hidden'));
	}

	function hasLinkOverride(): boolean {
		return hasStyleOverride(linkStyleOverrides);
	}

	function hasPlainLinkOverride(): boolean {
		return hasStyleOverride(plainLinkStyleOverrides);
	}

	function hasUnresolvedLinkOverride(): boolean {
		return hasStyleOverride(unresolvedLinkStyleOverrides);
	}

	function removeLinkRule(scope: 'global' | 'current', id: string): void {
		updateLinkRules(scope, removeRule(getLinkRules(scope), id));
	}

	function getLinkRuleOperator(rule: LinkStyleRule): NodeFilterOperator {
		return rule.operator ?? 'is';
	}

	function getVisibleLinkRuleField(rule: LinkStyleRule): LinkStyleField {
		return rule.field === 'relation' ? 'source-field' : rule.field;
	}

	function shouldShowLinkRuleValue(rule: LinkStyleRule): boolean {
		return !['has-value', 'empty', 'is-empty', 'is-not-empty'].includes(
			getLinkRuleOperator(rule),
		);
	}

	function getMetadataValueOptions(rule: LinkStyleRule): SuggestionOption[] {
		if (
			rule.value &&
			!metadataFieldOptions.some((option) => option.value === rule.value)
		) {
			return [
				{
					value: rule.value,
					label: rule.value,
					searchText: rule.value,
				},
				...metadataFieldOptions,
			];
		}
		return metadataFieldOptions;
	}
</script>

<section bind:this={styleHeader}>
	<header><h3>Links</h3></header>
</section>
<SettingsSection title="Visible links in this view">
	<ToggleSetting
		label="Show plain links"
		value={showPlainLinks}
		onChange={(value) => onVisibilityChange({ showPlainLinks: value })}
	/>
	<ToggleSetting
		label="Show unresolved links"
		value={showUnresolvedLinks}
		onChange={(value) => onVisibilityChange({ showUnresolvedLinks: value })}
	/>
</SettingsSection>
<SettingsSection title="Workspace default" bind:open={workspaceDefaultOpen}>
	<StyleRuleCard
		editorKind="Link style"
		title="Workspace default"
		impact="Workspace default for links; chart styles and rules may override it."
		summary={`${defaultLinkStyle.size}px · ${defaultLinkStyle.lineStyle}${defaultLinkStyle.hidden ? ' · Hidden' : ''}`}
		color={defaultLinkStyle.color}
		linePreview={defaultLinkStyle}
		open={editingRule === 'workspace-default'}
		onOpen={() => (editingRule = 'workspace-default')}
		onClose={() => (editingRule = '')}
	>
		<div class="knowledge-workspace-rule">
			<LinkVisualSettings
				value={defaultLinkStyle}
				commitKey="link:workspace-default"
				onPatch={updateDefaultLinkStyle}
			/>
			<LinkBehaviorSettings
				value={defaultLinkStyle}
				onPatch={updateDefaultLinkStyle}
			/>
		</div>
	</StyleRuleCard>
</SettingsSection>
<SettingsSection title="Chart overrides" bind:open={chartOverridesOpen}>
	{#snippet actions()}
		{#if !hasLinkOverride()}
			<ObsidianButton
				class="knowledge-workspace-add-rule-button"
				ariaLabel="Add chart link override"
				icon="plus"
				onClick={addLinkOverride}
			/>
		{/if}
	{/snippet}
	{#if hasLinkOverride()}
		{@const visual = activeLinkVisualValue()}
		<StyleRuleCard
			editorKind="Link style"
			title="This chart"
			impact="Applies to links in this chart; matching rules may override it."
			summary={`${visual.size}px · ${visual.lineStyle}${activeLinkHidden() ? ' · Hidden' : ''}`}
			linePreview={visual}
			color={visual.color}
			open={editingRule === 'chart-override'}
			onOpen={() => (editingRule = 'chart-override')}
			onClose={() => (editingRule = '')}
		>
			<div class="knowledge-workspace-rule">
				<div class="knowledge-workspace-style-rule-header">
					<ObsidianButton
						class="knowledge-workspace-remove-rule-button"
						ariaLabel="Remove chart link override"
						tooltip="Remove chart override"
						icon="trash-2"
						onClick={clearLinkOverride}
					/>
				</div>
				<LinkVisualSettings
					value={activeLinkVisualValue()}
					commitKey="link:chart-override"
					onPatch={updateLinkOverride}
				/>
				<LinkBehaviorSettings
					value={{
						label: activeLinkLabel(),
						showLabel: activeLinkShowLabel(),
						hidden: activeLinkHidden(),
					}}
					onPatch={updateLinkOverride}
				/>
			</div>
		</StyleRuleCard>
	{/if}
</SettingsSection>
{#each LINK_STYLE_SECTIONS as section}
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
					ariaLabel="Add link style rule"
					icon="plus"
					onClick={() => addLinkRule(section.scope)}
				/>
			{/snippet}
			{#each getLinkRules(section.scope) as rule (rule.id)}
				{@const condition =
					rule.field === 'all'
						? 'All links'
						: styleRuleCondition(
								rule.field === 'source-field'
									? 'Source field'
									: 'Relation',
								LINK_STYLE_OPERATOR_OPTIONS.find(
									(option) =>
										option.value ===
										getLinkRuleOperator(rule),
								)?.label ?? getLinkRuleOperator(rule),
								rule.value,
							)}
				{@const caption = styleRuleCaption(
					rule.name,
					condition,
					`${rule.size}px · ${Math.round((rule.opacity ?? 1) * 100)}%${rule.hidden ? ' · Hidden' : ''}`,
				)}
				<StyleRuleCard
					editorKind="Link style"
					title={caption.title}
					impact={section.scope === 'global'
						? 'Shared rule for matching links across charts.'
						: 'Shared rule for matching links in this chart.'}
					summary={caption.summary}
					color={rule.color}
					linePreview={rule}
					open={editingRule === `${section.scope}:${rule.id}`}
					onOpen={() => (editingRule = `${section.scope}:${rule.id}`)}
					onClose={() => (editingRule = '')}
					ruleId={`${section.scope}:${rule.id}`}
					dragScope={dragScopePrefix}
					canMoveUp={canMoveRule(
						getLinkRules(section.scope),
						rule.id,
						-1,
					)}
					canMoveDown={canMoveRule(
						getLinkRules(section.scope),
						rule.id,
						1,
					)}
					onMoveUp={() => moveLinkRule(section.scope, rule.id, -1)}
					onMoveDown={() => moveLinkRule(section.scope, rule.id, 1)}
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
									updateLinkRule(section.scope, rule.id, {
										name: name.trim() || undefined,
									})}
							/>
							<div class="knowledge-workspace-style-rule-actions">
								<ObsidianButton
									class="knowledge-workspace-move-rule-button"
									ariaLabel={section.scope === 'global'
										? 'Move to chart link rules'
										: 'Move to global link rules'}
									tooltip={section.scope === 'global'
										? 'Move to chart link rules'
										: 'Move to global link rules'}
									icon={section.scope === 'global'
										? 'layout-dashboard'
										: 'globe'}
									onClick={() =>
										moveLinkRuleToScope(
											section.scope,
											rule.id,
										)}
								/>
								<ObsidianButton
									class="knowledge-workspace-remove-rule-button"
									ariaLabel="Remove link style rule"
									icon="trash-2"
									onClick={() =>
										removeLinkRule(section.scope, rule.id)}
								/>
							</div>
						</div>
						<div
							class="knowledge-workspace-rule-row style-condition"
						>
							<PropertyPicker
								value={getVisibleLinkRuleField(rule)}
								options={LINK_STYLE_FIELD_OPTIONS}
								onSelect={(value) =>
									updateLinkRuleField(
										section.scope,
										rule.id,
										value as LinkStyleField,
									)}
							/>
							<ObsidianDropdown
								value={getLinkRuleOperator(rule)}
								options={LINK_STYLE_OPERATOR_OPTIONS}
								onChange={(value) =>
									updateLinkRule(section.scope, rule.id, {
										field: getVisibleLinkRuleField(rule),
										operator: value as NodeFilterOperator,
									})}
							/>
							{#if shouldShowLinkRuleValue(rule)}
								<ObsidianSuggestInput
									{app}
									type="text"
									placeholder="Value"
									value={rule.value}
									options={getMetadataValueOptions(rule)}
									showOnEmpty={true}
									onInput={(value) =>
										updateLinkRule(section.scope, rule.id, {
											field: getVisibleLinkRuleField(
												rule,
											),
											value,
										})}
									onSelect={(option) =>
										updateLinkRule(section.scope, rule.id, {
											field: getVisibleLinkRuleField(
												rule,
											),
											value: option.value,
										})}
								/>
							{:else}
								<ObsidianTextInput
									type="text"
									placeholder=""
									disabled={true}
									value={rule.value}
									onInput={(value) =>
										updateLinkRule(section.scope, rule.id, {
											field: getVisibleLinkRuleField(
												rule,
											),
											value,
										})}
								/>
							{/if}
						</div>
						<LinkVisualSettings
							value={{
								color: rule.color,
								size: rule.size,
								opacity: rule.opacity ?? 1,
								lineStyle: rule.lineStyle,
								arrowStyle: rule.arrowStyle ?? 'filled',
								arrowSize: rule.arrowSize ?? 1,
							}}
							commitKey={`link:${section.scope}:${rule.id}`}
							onPatch={(patch) =>
								updateLinkRule(section.scope, rule.id, patch)}
						/>
						<LinkBehaviorSettings
							value={{
								label: rule.label,
								showLabel: rule.showLabel,
								hidden: rule.hidden,
							}}
							onPatch={(patch) =>
								updateLinkRule(section.scope, rule.id, patch)}
						/>
					</div>
				</StyleRuleCard>
			{/each}
		</SettingsSection>
	</div>
{/each}
{#if showUnresolvedLinks}
	<SettingsSection title="Unresolved links" bind:open={unresolvedLinksOpen}>
		{#snippet actions()}
			{#if hasUnresolvedLinkOverride()}
				<ObsidianButton
					class="knowledge-workspace-remove-rule-button"
					ariaLabel="Reset unresolved link style"
					icon="rotate-ccw"
					onClick={clearUnresolvedLinkOverride}
				/>
			{/if}
		{/snippet}
		<div class="knowledge-workspace-rule">
			<LinkVisualSettings
				value={activeUnresolvedLinkVisualValue()}
				commitKey="link:unresolved"
				onPatch={updateUnresolvedLinkOverride}
			/>
			<LinkBehaviorSettings
				value={{ hidden: activeUnresolvedLinkHidden() }}
				onPatch={updateUnresolvedLinkOverride}
			/>
		</div>
	</SettingsSection>
{/if}
{#if showPlainLinks}
	<SettingsSection title="Plain links" bind:open={plainLinksOpen}>
		{#snippet actions()}
			{#if hasPlainLinkOverride()}
				<ObsidianButton
					class="knowledge-workspace-remove-rule-button"
					ariaLabel="Reset plain link style"
					icon="rotate-ccw"
					onClick={clearPlainLinkOverride}
				/>
			{/if}
		{/snippet}
		<div class="knowledge-workspace-rule">
			<LinkVisualSettings
				value={activePlainLinkVisualValue()}
				commitKey="link:plain"
				onPatch={updatePlainLinkOverride}
			/>
			<LinkBehaviorSettings
				value={{ hidden: activePlainLinkHidden() }}
				onPatch={updatePlainLinkOverride}
			/>
		</div>
	</SettingsSection>
{/if}
