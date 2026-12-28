<script lang="ts" generics="T extends NodeStyleRule | LinkStyleRule">
	import type { Snippet } from 'svelte';
	import type { NodeStyleRule, LinkStyleRule } from '@/core/types';
	import type { StyleRuleEditor } from '@/ui/filter/style-rule-editor';
	import { styleRuleCaption } from '@/ui/filter/style-rule-caption';
	import { styleRuleDropZone } from '@/ui/filter/style-rule-drop';
	import {
		canMoveRule,
		type StyleRuleScope,
	} from '@/ui/filter/filter-style-rules';
	import SettingsSection from '@/ui/settings/SettingsSection.svelte';
	import StyleRuleCard from '@/ui/filter-panel/StyleRuleCard.svelte';
	import TextSetting from '@/ui/settings/fields/TextSetting.svelte';
	import ObsidianButton from '@/ui/obsidian/ObsidianButton.svelte';

	let {
		editor,
		kind,
		describe,
		children,
	}: {
		editor: StyleRuleEditor<T>;
		kind: 'note' | 'link';
		describe: (rule: T) => string;
		children: Snippet<[T, StyleRuleScope]>;
	} = $props();
	const scopes: StyleRuleScope[] = ['global', 'current'];
	const subject = $derived(kind === 'note' ? 'nodes' : 'links');
</script>

{#each scopes as scope}
	{@const rules = editor.read(scope)}
	{@const moveLabel = `Move to ${scope === 'global' ? 'chart' : 'global'} ${kind} rules`}
	<div
		use:styleRuleDropZone={{
			key: editor.dragScope,
			onDrop: (payload) => editor.drop(payload, scope),
		}}
	>
		<SettingsSection
			title={`${scope === 'global' ? 'Global' : 'Chart'} ${kind} rules`}
			bind:open={editor.state.ruleSectionsOpen[scope]}
		>
			{#snippet actions()}
				<ObsidianButton
					class="knowledge-workspace-add-rule-button"
					ariaLabel={`Add ${kind} style rule`}
					icon="plus"
					onClick={() => editor.add(scope)}
				/>
			{/snippet}
			{#each rules as rule (rule.id)}
				{@const key = `${scope}:${rule.id}`}
				{@const condition = describe(rule)}
				{@const caption = styleRuleCaption(
					rule.name,
					condition,
					`${rule.size}px · ${Math.round((rule.opacity ?? 1) * 100)}%${'hidden' in rule && rule.hidden ? ' · Hidden' : ''}`,
				)}
				<StyleRuleCard
					editorKind={kind === 'note' ? 'Node style' : 'Link style'}
					sourceLabel={kind === 'note'
						? editor.state.sourceLabel
						: undefined}
					title={caption.title}
					impact={`Shared rule for matching ${subject} ${scope === 'global' ? 'across charts' : 'in this chart'}.`}
					summary={caption.summary}
					color={rule.color}
					nodeShape={'shape' in rule
						? (rule.shape ?? 'circle')
						: 'circle'}
					linePreview={'lineStyle' in rule ? rule : undefined}
					open={editor.state.key === key}
					onOpen={() => editor.open(key)}
					onClose={() => editor.open('')}
					ruleId={key}
					dragScope={editor.dragScope}
					canMoveUp={canMoveRule(rules, rule.id, -1)}
					canMoveDown={canMoveRule(rules, rule.id, 1)}
					onMoveUp={() => editor.move(scope, rule.id, -1)}
					onMoveDown={() => editor.move(scope, rule.id, 1)}
					onDropRule={(payload, after) =>
						editor.drop(payload, scope, rule.id, after)}
				>
					<div class="knowledge-workspace-rule">
						<div class="knowledge-workspace-style-rule-header">
							<TextSetting
								label="Name"
								value={rule.name ?? ''}
								placeholder={condition}
								onChange={(name) =>
									editor.rename(scope, rule.id, name)}
							/>
							<div class="knowledge-workspace-style-rule-actions">
								<ObsidianButton
									class="knowledge-workspace-move-rule-button"
									ariaLabel={moveLabel}
									tooltip={moveLabel}
									icon={scope === 'global'
										? 'layout-dashboard'
										: 'globe'}
									onClick={() =>
										editor.switchScope(scope, rule.id)}
								/>
								<ObsidianButton
									class="knowledge-workspace-remove-rule-button"
									ariaLabel={`Remove ${kind} style rule`}
									icon="trash-2"
									onClick={() =>
										editor.remove(scope, rule.id)}
								/>
							</div>
						</div>
						{@render children(rule, scope)}
					</div>
				</StyleRuleCard>
			{/each}
		</SettingsSection>
	</div>
{/each}
