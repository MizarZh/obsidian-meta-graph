<script lang="ts">
	import ToggleSetting from '@/ui/settings/fields/ToggleSetting.svelte';
	import type { App } from 'obsidian';
	import SettingsSection from '@/ui/settings/SettingsSection.svelte';
	import StyleRuleCard from '@/ui/filter-panel/StyleRuleCard.svelte';
	import StyleRuleSections from '@/ui/filter-panel/StyleRuleSections.svelte';
	import {
		createStyleRuleEditor,
		initialStyleEditorState,
	} from '@/ui/filter/style-rule-editor';
	import { styleRuleCondition } from '@/ui/filter/style-rule-caption';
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
	import {
		activeLinkLineStyle as resolveActiveLinkLineStyle,
		activeLinkArrowStyle as resolveActiveLinkArrowStyle,
		activeLinkStyleValue as resolveActiveLinkStyleValue,
		createLinkStyleRule,
		hasStyleOverride,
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

	const editorState = $state(initialStyleEditorState());
	const editor = createStyleRuleEditor<LinkStyleRule>(editorState, {
		read: (scope) =>
			scope === 'global' ? globalLinkStyleRules : linkStyleRules,
		write: (scope, rules) =>
			scope === 'global'
				? onGlobalLinkStyleRulesChange(rules)
				: onLinkStyleRulesChange(rules),
		transfer: (id, scope) => onMoveLinkStyleRule(id, scope),
		create: createLinkStyleRule,
	});
	let styleHeader: HTMLElement;
	let unresolvedLinksOpen = $state(true);
	let plainLinksOpen = $state(true);
	const hasChartOverride = $derived(hasLinkOverride());
	$effect(() => {
		editorState.workspaceDefaultOpen = !hasChartOverride;
	});
	$effect(() =>
		editor.handleRequest(
			styleEditorRequest,
			() => styleHeader,
			() => {
				unresolvedLinksOpen = true;
				plainLinksOpen = true;
			},
		),
	);
	const metadataFieldOptions = $derived(
		metadataFieldSuggestions.map((field) => ({
			value: field,
			label: field,
			searchText: field,
		})),
	);

	function updateLinkRuleField(
		scope: 'global' | 'current',
		id: string,
		field: LinkStyleField,
	): void {
		editor.patch(scope, id, {
			field,
			operator: 'is',
			value: '',
		});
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
		editorState.chartOverridesOpen = true;
		editorState.workspaceDefaultOpen = false;
		editor.open('chart-override');
		onLinkStyleOverrides({ ...defaultLinkStyle });
	}

	function clearLinkOverride(): void {
		if (editorState.key === 'chart-override') editorState.key = '';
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
	function describeRule(rule: LinkStyleRule) {
		return rule.field === 'all'
			? 'All links'
			: styleRuleCondition(
					rule.field === 'source-field' ? 'Source field' : 'Relation',
					LINK_STYLE_OPERATOR_OPTIONS.find(
						(option) => option.value === getLinkRuleOperator(rule),
					)?.label ?? getLinkRuleOperator(rule),
					rule.value,
				);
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
<SettingsSection
	title="Workspace default"
	bind:open={editorState.workspaceDefaultOpen}
>
	<StyleRuleCard
		editorKind="Link style"
		title="Workspace default"
		impact="Workspace default for links; chart styles and rules may override it."
		summary={`${defaultLinkStyle.size}px · ${defaultLinkStyle.lineStyle}${defaultLinkStyle.hidden ? ' · Hidden' : ''}`}
		color={defaultLinkStyle.color}
		linePreview={defaultLinkStyle}
		open={editorState.key === 'workspace-default'}
		onOpen={() => editor.open('workspace-default')}
		onClose={() => editor.open('')}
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
<SettingsSection
	title="Chart overrides"
	bind:open={editorState.chartOverridesOpen}
>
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
			open={editorState.key === 'chart-override'}
			onOpen={() => editor.open('chart-override')}
			onClose={() => editor.open('')}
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
<StyleRuleSections {editor} kind="link" describe={describeRule}>
	{#snippet children(rule, scope)}
		<div class="knowledge-workspace-rule-row style-condition">
			<PropertyPicker
				value={getVisibleLinkRuleField(rule)}
				options={LINK_STYLE_FIELD_OPTIONS}
				onSelect={(value) =>
					updateLinkRuleField(
						scope,
						rule.id,
						value as LinkStyleField,
					)}
			/>
			<ObsidianDropdown
				value={getLinkRuleOperator(rule)}
				options={LINK_STYLE_OPERATOR_OPTIONS}
				onChange={(value) =>
					editor.patch(scope, rule.id, {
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
						editor.patch(scope, rule.id, {
							field: getVisibleLinkRuleField(rule),
							value,
						})}
					onSelect={(option) =>
						editor.patch(scope, rule.id, {
							field: getVisibleLinkRuleField(rule),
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
						editor.patch(scope, rule.id, {
							field: getVisibleLinkRuleField(rule),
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
			commitKey={`link:${scope}:${rule.id}`}
			onPatch={(patch) => editor.patch(scope, rule.id, patch)}
		/>
		<LinkBehaviorSettings
			value={{
				label: rule.label,
				showLabel: rule.showLabel,
				hidden: rule.hidden,
			}}
			onPatch={(patch) => editor.patch(scope, rule.id, patch)}
		/>
	{/snippet}
</StyleRuleSections>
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
