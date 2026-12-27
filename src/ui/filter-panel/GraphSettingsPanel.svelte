<script lang="ts">
	import type { App } from 'obsidian';
	import SettingsSection from '@/ui/settings/SettingsSection.svelte';
	import DropdownSetting from '@/ui/settings/fields/DropdownSetting.svelte';
	import SegmentedSetting from '@/ui/settings/fields/SegmentedSetting.svelte';
	import SliderSetting from '@/ui/settings/fields/SliderSetting.svelte';
	import TextSetting from '@/ui/settings/fields/TextSetting.svelte';
	import ToggleSetting from '@/ui/settings/fields/ToggleSetting.svelte';
	import FlowRelationRules from '@/ui/filter-panel/FlowRelationRules.svelte';
	import ObsidianButton from '@/ui/obsidian/ObsidianButton.svelte';
	import { MAX_FLOW_CORNER_RADIUS } from '@/workspace/meta-graph-model';
	import { normalizeFlowLayoutKind } from '@/core/types';
	import { getChartTypeName } from '@/core/chart-types';
	import type { SettingOption } from '@/ui/settings/types';
	import type {
		ArcDirection,
		NodeBadgeSettings,
		FlowDirection,
		FlowEdgeStyle,
		FlowRelationRule,
		GraphQuery,
		LayoutNodeSort,
		LayoutSortDirection,
		ViewMode,
	} from '@/core/types';

	let {
		app,
		nodeBadges,
		onNodeBadges,
		mode,
		cubeFaceOpacity,
		mergeReciprocalEdges = false,
		onMergeReciprocalEdges,
		parallelEdgeStyle = 'curve',
		onParallelEdgeStyle,
		cubeSize,
		cubeFreeCamera,
		flowTextNodes,
		flowSimplifyEdges,
		onFlowTextNodes,
		onFlowSimplifyEdges,
		flowLayout,
		onFlowLayout,
		networkLayout,
		onNetworkLayout,
		stableLayout,
		onStableLayout,
		enableForceLayout,
		flowEdgeStyle,
		flowDirection,
		flowCornerRadius,
		flowRelationRules,
		flowRelationConflictCount,
		flowRelationFieldSuggestions,
		arcDirection,
		nodeSort,
		nodeSortDirection,
		graphCenterForce,
		graphRepelForce,
		graphLinkForce,
		graphDragLinkForce,
		graphReturnForce,
		graphLinkDistance,
		flowLayerSpacing,
		flowLaneSpacing,
		arcSpacing,
		query,
		onFlowEdgeStyle,
		onFlowDirection,
		onFlowCornerRadius,
		onFlowRelationRules,
		onArcDirection,
		onLayoutNodeSort,
		onLayoutSortDirection,
		onCubeFaceOpacity,
		onCubeSize,
		onCubeFreeCamera,
		onEnableForceLayout,
		onGraphCenterForce,
		onGraphRepelForce,
		onGraphLinkForce,
		onGraphDragLinkForce,
		onGraphReturnForce,
		onResetGraphForces,
		onGraphLinkDistance,
		onFlowLayerSpacing,
		onFlowLaneSpacing,
		onArcSpacing,
		onChange,
	}: {
		app: App;
		nodeBadges: NodeBadgeSettings;
		onNodeBadges: (value: NodeBadgeSettings) => void;
		mode: ViewMode;
		cubeFaceOpacity: number;
		mergeReciprocalEdges?: boolean;
		onMergeReciprocalEdges: (value: boolean) => void;
		parallelEdgeStyle?: 'straight' | 'curve';
		onParallelEdgeStyle: (value: 'straight' | 'curve') => void;
		cubeSize: number;
		cubeFreeCamera: boolean;
		flowTextNodes: boolean;
		flowSimplifyEdges: boolean;
		onFlowTextNodes: (value: boolean) => void;
		onFlowSimplifyEdges: (value: boolean) => void;
		flowLayout: import('@/core/types').FlowLayoutKind;
		onFlowLayout: (value: import('@/core/types').FlowLayoutKind) => void;
		networkLayout: import('@/core/types').NetworkLayoutKind;
		onNetworkLayout: (
			value: import('@/core/types').NetworkLayoutKind,
		) => void;
		stableLayout: boolean;
		onStableLayout: (value: boolean) => void;
		enableForceLayout: boolean;
		flowEdgeStyle: FlowEdgeStyle;
		flowDirection: FlowDirection;
		flowCornerRadius: number;
		flowRelationRules: FlowRelationRule[];
		flowRelationConflictCount: number;
		flowRelationFieldSuggestions: string[];
		arcDirection: ArcDirection;
		nodeSort: LayoutNodeSort;
		nodeSortDirection: LayoutSortDirection;
		graphCenterForce: number;
		graphRepelForce: number;
		graphLinkForce: number;
		graphDragLinkForce: number;
		graphReturnForce: number;
		graphLinkDistance: number;
		flowLayerSpacing: number;
		flowLaneSpacing: number;
		arcSpacing: number;
		query: GraphQuery;
		onFlowEdgeStyle: (style: FlowEdgeStyle) => void;
		onFlowDirection: (direction: FlowDirection) => void;
		onFlowCornerRadius: (radius: number) => void;
		onFlowRelationRules: (rules: FlowRelationRule[]) => void;
		onArcDirection: (direction: ArcDirection) => void;
		onLayoutNodeSort: (sort: LayoutNodeSort) => void;
		onLayoutSortDirection: (direction: LayoutSortDirection) => void;
		onCubeFaceOpacity: (value: number) => void;
		onCubeSize: (value: number) => void;
		onCubeFreeCamera: (value: boolean) => void;
		onEnableForceLayout: (value: boolean) => void;
		onGraphCenterForce: (value: number) => void;
		onGraphRepelForce: (value: number) => void;
		onGraphLinkForce: (value: number) => void;
		onGraphDragLinkForce: (value: number) => void;
		onGraphReturnForce: (value: number) => void;
		onResetGraphForces: () => void;
		onGraphLinkDistance: (value: number) => void;
		onFlowLayerSpacing: (spacing: number) => void;
		onFlowLaneSpacing: (spacing: number) => void;
		onArcSpacing: (spacing: number) => void;
		onChange: (patch: Partial<Omit<GraphQuery, 'roots'>>) => void;
	} = $props();

	let queryOpen = $state(true);
	let layoutOpen = $state(true);
	let forcesOpen = $state(true);
	let displayOpen = $state(true);
	let flowDetailsOpen = $state(true);
	let sortOpen = $state(true);

	type ModeSettingVisibility = {
		graphLayout: boolean;
		graph3dLayout: boolean;
		graphForces: boolean;
		flowLayout: boolean;
		arcLayout: boolean;
		sort: boolean;
		cubeDisplay: boolean;
	};

	const MODE_SETTING_VISIBILITY: Record<ViewMode, ModeSettingVisibility> = {
		graph: {
			graphLayout: true,
			graph3dLayout: false,
			graphForces: true,
			flowLayout: false,
			arcLayout: false,
			sort: false,
			cubeDisplay: false,
		},
		'graph-3d': {
			graphLayout: false,
			graph3dLayout: true,
			graphForces: false,
			flowLayout: false,
			arcLayout: false,
			sort: false,
			cubeDisplay: false,
		},
		cube: {
			graphLayout: false,
			graph3dLayout: false,
			graphForces: false,
			flowLayout: false,
			arcLayout: false,
			sort: false,
			cubeDisplay: true,
		},
		free: {
			graphLayout: false,
			graph3dLayout: false,
			graphForces: false,
			flowLayout: false,
			arcLayout: false,
			sort: false,
			cubeDisplay: false,
		},
		flow: {
			graphLayout: false,
			graph3dLayout: false,
			graphForces: false,
			flowLayout: true,
			arcLayout: false,
			sort: false,
			cubeDisplay: false,
		},
		arc: {
			graphLayout: false,
			graph3dLayout: false,
			graphForces: false,
			flowLayout: false,
			arcLayout: true,
			sort: true,
			cubeDisplay: false,
		},
		'hierarchical-edge-bundling': {
			graphLayout: false,
			graph3dLayout: false,
			graphForces: false,
			flowLayout: false,
			arcLayout: false,
			sort: true,
			cubeDisplay: false,
		},
	};

	const settingsVisibility = $derived(MODE_SETTING_VISIBILITY[mode]);

	function formatCompact(value: number, precision: number): string {
		return value.toFixed(precision).replace(/\.?0+$/u, '');
	}

	const NODE_SORT_OPTIONS: Array<{ value: LayoutNodeSort; label: string }> = [
		{ value: 'name', label: 'Name' },
		{ value: 'path', label: 'Path' },
		{ value: 'folder', label: 'Folder' },
		{ value: 'type', label: 'Type' },
		{ value: 'tag', label: 'Tag' },
		{ value: 'domain', label: 'Domain' },
		{ value: 'created', label: 'Created time' },
		{ value: 'modified', label: 'Modified time' },
		{ value: 'degree', label: 'Degree' },
		{ value: 'in-degree', label: 'In degree' },
		{ value: 'out-degree', label: 'Out degree' },
	];

	const SORT_DIRECTION_OPTIONS: Array<{
		value: LayoutSortDirection;
		label: string;
	}> = [
		{ value: 'asc', label: 'Ascending' },
		{ value: 'desc', label: 'Descending' },
	];
	const ARC_DIRECTION_OPTIONS: SettingOption<ArcDirection>[] = [
		{
			value: 'right',
			label: 'Right',
			icon: 'arrow-right',
			tooltip: 'Right',
		},
		{ value: 'left', label: 'Left', icon: 'arrow-left', tooltip: 'Left' },
		{ value: 'up', label: 'Up', icon: 'arrow-up', tooltip: 'Up' },
		{ value: 'down', label: 'Down', icon: 'arrow-down', tooltip: 'Down' },
	];
	const FLOW_DIRECTION_OPTIONS: SettingOption<FlowDirection>[] = [
		{
			value: 'LR',
			label: 'Left to right',
			icon: 'arrow-right',
			tooltip: 'Left to right',
		},
		{
			value: 'RL',
			label: 'Right to left',
			icon: 'arrow-left',
			tooltip: 'Right to left',
		},
		{
			value: 'TD',
			label: 'Top to bottom',
			icon: 'arrow-down',
			tooltip: 'Top to bottom',
		},
		{
			value: 'DT',
			label: 'Bottom to top',
			icon: 'arrow-up',
			tooltip: 'Bottom to top',
		},
	];
	const FLOW_EDGE_STYLE_OPTIONS: Array<{
		value: FlowEdgeStyle;
		label: string;
	}> = [
		{ value: 'straight', label: 'Straight' },
		{ value: 'curve', label: 'Curve' },
		{ value: 'spline', label: 'Spline' },
		{ value: 'orthogonal', label: 'Orthogonal' },
		{ value: 'bundled', label: 'Bundled' },
	];
	const CAMERA_MODE_OPTIONS = [
		{ value: 'free', label: 'Free' },
		{ value: 'locked', label: 'Lock up' },
	] as const;
</script>

<section class="knowledge-workspace-view-settings">
	<header><h3>{getChartTypeName(mode)} settings</h3></header>

	{#if settingsVisibility.graphLayout}
		<SettingsSection title="Layout" bind:open={layoutOpen}>
			<DropdownSetting
				label="Algorithm"
				description={networkLayout === 'multilevel-stress'
					? 'Experimental. Use a repeatable initial layout when no positions are saved.'
					: ''}
				value={networkLayout}
				options={[
					{ value: 'force-atlas', label: 'ForceAtlas2' },
					{ value: 'multilevel-stress', label: 'Multilevel stress' },
				]}
				onChange={(value) =>
					onNetworkLayout(
						value === 'multilevel-stress' ? value : 'force-atlas',
					)}
			/>
			{#if networkLayout === 'force-atlas'}
				<ToggleSetting
					label="Stable layout"
					description="Experimental. Start from the same positions on each run."
					value={stableLayout}
					onChange={onStableLayout}
				/>
			{/if}
			<ToggleSetting
				label="Interactive forces"
				description="Let nearby nodes follow as you drag."
				value={enableForceLayout}
				onChange={onEnableForceLayout}
			/>
		</SettingsSection>
	{:else if settingsVisibility.graph3dLayout}
		<SettingsSection title="Layout" bind:open={layoutOpen}>
			<ToggleSetting
				label="Drag nodes"
				value={enableForceLayout}
				onChange={onEnableForceLayout}
			/>
		</SettingsSection>
	{/if}
	{#if settingsVisibility.graphForces}
		<SettingsSection title="Forces" bind:open={forcesOpen}>
			{#snippet actions()}
				<ObsidianButton
					text="Reset"
					tooltip="Reset forces and link distance"
					ariaLabel="Reset forces and link distance"
					onClick={onResetGraphForces}
				/>
			{/snippet}
			<SliderSetting
				label="Link distance"
				value={graphLinkDistance}
				min={50}
				max={Math.max(800, graphLinkDistance)}
				step={10}
				format={(value) => `${Math.round(value)}`}
				onChange={onGraphLinkDistance}
				commitOnRelease={true}
			/>
			<SliderSetting
				label="Center force"
				tooltip="Higher values keep the graph more compact."
				value={graphCenterForce}
				min={0}
				max={Math.max(5, graphCenterForce)}
				step={0.05}
				format={(value) => formatCompact(value, 2)}
				onChange={onGraphCenterForce}
				commitOnRelease={true}
			/>
			<SliderSetting
				label="Repel force"
				tooltip="Higher values spread nearby nodes apart. Start with link distance to adjust spacing."
				value={graphRepelForce}
				min={0}
				max={Math.max(20, graphRepelForce)}
				step={0.1}
				format={(value) => formatCompact(value, 1)}
				onChange={onGraphRepelForce}
				commitOnRelease={true}
			/>
			<SliderSetting
				label="Link force"
				tooltip="Higher values make connected nodes respond more strongly when dragging."
				value={graphLinkForce}
				min={0}
				max={Math.max(5, graphLinkForce)}
				step={0.05}
				format={(value) => formatCompact(value, 2)}
				onChange={onGraphLinkForce}
				commitOnRelease={true}
			/>
			{#if enableForceLayout}
				<SliderSetting
					label="Drag response"
					tooltip="How strongly neighbors move while you drag a note."
					value={graphDragLinkForce}
					min={0}
					max={Math.max(2, graphDragLinkForce)}
					step={0.05}
					format={(value) => formatCompact(value, 2)}
					onChange={onGraphDragLinkForce}
					commitOnRelease={true}
				/>
				<SliderSetting
					label="Spring back"
					tooltip="How strongly links pull a released note back toward its neighbors."
					value={graphReturnForce}
					min={0}
					max={Math.max(2.5, graphReturnForce)}
					step={0.05}
					disabled={graphLinkForce === 0}
					format={(value) => formatCompact(value, 2)}
					onChange={onGraphReturnForce}
					commitOnRelease={true}
				/>
			{/if}
		</SettingsSection>
	{/if}
	{#if settingsVisibility.flowLayout}
		<SettingsSection title="Layout" bind:open={layoutOpen}>
			<DropdownSetting
				label="Algorithm"
				value={flowLayout}
				options={[
					{ value: 'elk', label: 'ELK' },
					{ value: 'stable-layered', label: 'Stable layered' },
					{ value: 'elk-fast', label: 'ELK fast' },
					{
						value: 'elk-interactive',
						label: 'ELK fully interactive',
					},
				]}
				description={flowLayout === 'stable-layered'
					? 'Keep existing branches steady. Prerequisites come first. Use relation rules to override the order.'
					: flowLayout === 'elk-fast'
						? 'Faster layout may introduce more edge crossings.'
						: flowLayout === 'elk-interactive'
							? 'Experimental. Reuse earlier layouts in this session.'
							: ''}
				onChange={(value) =>
					onFlowLayout(normalizeFlowLayoutKind(value))}
			/>
			<SegmentedSetting
				label="Direction"
				value={flowDirection}
				options={FLOW_DIRECTION_OPTIONS}
				onChange={onFlowDirection}
			/>
			<ToggleSetting
				label="Text box nodes"
				value={flowTextNodes}
				description="Show each title in a box. Switch off to restore node shapes."
				onChange={onFlowTextNodes}
			/>
			<ToggleSetting
				label="Simplify links"
				value={flowSimplifyEdges}
				description="Hide shortcuts along the same relation. Hover over a node to see all its direct links."
				onChange={onFlowSimplifyEdges}
			/>
			<SliderSetting
				label="Layer spacing"
				value={flowLayerSpacing}
				min={0.25}
				max={4}
				step={0.25}
				format={(value) => formatCompact(value, 2)}
				onChange={onFlowLayerSpacing}
				commitOnRelease={true}
			/>
			<SliderSetting
				label="Lane spacing"
				value={flowLaneSpacing}
				min={0.25}
				max={4}
				step={0.25}
				format={(value) => formatCompact(value, 2)}
				onChange={onFlowLaneSpacing}
				commitOnRelease={true}
			/>
		</SettingsSection>
	{:else if settingsVisibility.arcLayout}
		<SettingsSection title="Layout" bind:open={layoutOpen}>
			<SegmentedSetting
				label="Direction"
				value={arcDirection}
				options={ARC_DIRECTION_OPTIONS}
				onChange={onArcDirection}
			/>
			<SliderSetting
				label="Spacing"
				value={arcSpacing}
				min={0.25}
				max={4}
				step={0.25}
				format={(value) => formatCompact(value, 2)}
				onChange={onArcSpacing}
				commitOnRelease={true}
			/>
		</SettingsSection>
	{/if}
	{#if settingsVisibility.sort}
		<SettingsSection title="Sort" bind:open={sortOpen}>
			<DropdownSetting
				label="Sort by"
				value={nodeSort}
				options={NODE_SORT_OPTIONS}
				onChange={(value) => onLayoutNodeSort(value as LayoutNodeSort)}
			/>
			<DropdownSetting
				label="Order"
				value={nodeSortDirection}
				options={SORT_DIRECTION_OPTIONS}
				onChange={(value) =>
					onLayoutSortDirection(value as LayoutSortDirection)}
			/>
		</SettingsSection>
	{/if}
	{#if mode === 'graph' || mode === 'free'}
		<SettingsSection title="Links">
			<ToggleSetting
				label="Merge reciprocal links"
				description="Combine matching related links and next/prerequisite pairs that share a style."
				value={mergeReciprocalEdges}
				onChange={onMergeReciprocalEdges}
			/>
			{#if mode === 'graph'}
				<SegmentedSetting
					label="Parallel edges"
					value={parallelEdgeStyle}
					options={[
						{ value: 'straight', label: 'Straight' },
						{ value: 'curve', label: 'Curved' },
					]}
					onChange={onParallelEdgeStyle}
				/>
			{/if}
		</SettingsSection>
	{/if}
	{#if mode === 'flow'}
		<SettingsSection title="Links" bind:open={flowDetailsOpen}>
			<DropdownSetting
				label="Line style"
				value={flowEdgeStyle}
				options={FLOW_EDGE_STYLE_OPTIONS}
				onChange={(value) => onFlowEdgeStyle(value as FlowEdgeStyle)}
			/>
			{#if flowEdgeStyle === 'orthogonal' || flowEdgeStyle === 'bundled'}
				<SliderSetting
					label="Corner radius"
					value={flowCornerRadius}
					min={0}
					max={MAX_FLOW_CORNER_RADIUS}
					step={1}
					format={(value) => `${Math.round(value)}`}
					onChange={onFlowCornerRadius}
					commitOnRelease={true}
				/>
			{/if}
			<FlowRelationRules
				{app}
				rules={flowRelationRules}
				fields={flowRelationFieldSuggestions}
				conflictCount={flowRelationConflictCount}
				onChange={onFlowRelationRules}
			/>
		</SettingsSection>
	{/if}
	<SettingsSection title="Visible nodes and links" bind:open={queryOpen}>
		<TextSetting
			label="Max nodes"
			type="number"
			min="1"
			max="9999"
			step="1"
			value={query.maxNodes}
			onChange={(value) => {
				const parsed = Number.parseInt(value, 10);
				if (Number.isFinite(parsed) && parsed > 0) {
					onChange({ maxNodes: parsed });
				}
			}}
		/>
		<ToggleSetting
			label="Show isolated nodes"
			value={query.showIsolatedNodes}
			onChange={(value) => onChange({ showIsolatedNodes: value })}
		/>
		<ToggleSetting
			label="Show plain links"
			value={query.showPlainLinks}
			onChange={(value) => onChange({ showPlainLinks: value })}
		/>
		<ToggleSetting
			label="Show unresolved links"
			value={query.showUnresolvedLinks}
			onChange={(value) => onChange({ showUnresolvedLinks: value })}
		/>
	</SettingsSection>
	{#if settingsVisibility.cubeDisplay}
		<SettingsSection title="Display" bind:open={displayOpen}>
			<SegmentedSetting
				label="Camera mode"
				value={cubeFreeCamera ? 'free' : 'locked'}
				options={CAMERA_MODE_OPTIONS}
				onChange={(value) => onCubeFreeCamera(value === 'free')}
			/>
			<SliderSetting
				label="Cube size"
				value={cubeSize}
				min={120}
				max={320}
				step={10}
				format={(value) => `${Math.round(value)}`}
				onChange={onCubeSize}
				onCommit={onCubeSize}
			/>
			<SliderSetting
				label="Face opacity"
				value={cubeFaceOpacity}
				min={0.05}
				max={1}
				step={0.05}
				format={(value) => `${Math.round(value * 100)}%`}
				onChange={onCubeFaceOpacity}
				onCommit={onCubeFaceOpacity}
			/>
		</SettingsSection>
	{/if}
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
</section>
