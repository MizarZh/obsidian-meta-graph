<script lang="ts">
	import type { Snippet } from 'svelte';
	import type {
		CornerPanelId,
		CornerPosition,
		OverlayLayout,
	} from '@/core/types/overlay';
	import {
		CORNER_POSITIONS,
		PANEL_LABELS,
		activeOverlayTab,
	} from '@/workspace/meta-graph/overlay-layout';
	import ObsidianButton from '@/ui/obsidian/ObsidianButton.svelte';

	let {
		layout,
		preferred,
		collapsed,
		showTrace,
		showMinimap,
		showLegend,
		hasTraceSource,
		onSelect,
		onToggle,
		children,
	}: {
		layout: OverlayLayout;
		preferred: Partial<Record<CornerPosition, CornerPanelId>>;
		collapsed: Partial<Record<CornerPosition, boolean>>;
		showTrace: boolean;
		showMinimap: boolean;
		showLegend: boolean;
		hasTraceSource: boolean;
		onSelect: (position: CornerPosition, id: CornerPanelId) => void;
		onToggle: (position: CornerPosition) => void;
		children: Snippet<[CornerPanelId]>;
	} = $props();

	const visible = $derived.by(() => {
		const ids: CornerPanelId[] = [];
		if (showTrace) ids.push('trace');
		if (showMinimap) ids.push('minimap');
		if (showLegend) ids.push('legend');
		return ids;
	});

	function rows(position: CornerPosition) {
		const side = position.endsWith('left') ? 'left' : 'right';
		return visible.some(
			(id) =>
				layout.positions[id] !== position &&
				layout.positions[id].endsWith(side),
		)
			? 2
			: 1;
	}
</script>

{#each CORNER_POSITIONS as position}
	{@const panels = visible.filter((id) => layout.positions[id] === position)}
	{@const active =
		panels.find((id) => id === preferred[position]) ??
		activeOverlayTab(layout, position, panels)}
	{@const closed = collapsed[position] ?? false}
	{@const toggleLabel = closed ? 'Expand' : 'Collapse'}
	{#if active}
		<aside
			class="knowledge-workspace-corner-panels"
			data-position={position}
			style:--corner-rows={rows(position)}
			class:trace-active={active === 'trace'}
			aria-label="Graph overlays"
		>
			{#if !closed}
				{@render children(active)}
			{/if}
			<div class="knowledge-workspace-corner-heading">
				<ObsidianButton
					showLabelWithIcon
					text={PANEL_LABELS[active]}
					icon={closed !== position.startsWith('top')
						? 'chevron-up'
						: 'chevron-down'}
					ariaLabel={`${toggleLabel} ${active}`}
					ariaExpanded={!closed}
					onClick={() => onToggle(position)}
				/>
			</div>
			{#if panels.length > 1}
				<div
					class="knowledge-workspace-corner-tabs knowledge-workspace-segmented knowledge-workspace-setting-segmented"
					role="group"
					aria-label="Choose overlay"
				>
					{#each panels as id (id)}
						<ObsidianButton
							text={PANEL_LABELS[id] +
								(id === 'trace' && hasTraceSource ? ' ·' : '')}
							active={active === id}
							ariaPressed={active === id}
							tooltip={active === id
								? `${toggleLabel} ${PANEL_LABELS[id]}`
								: PANEL_LABELS[id]}
							onClick={() =>
								active === id
									? onToggle(position)
									: onSelect(position, id)}
						/>
					{/each}
				</div>
			{/if}
		</aside>
	{/if}
{/each}
