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
	import { supportsTimeline } from '@/graph/timeline';
	import { supportsPlanarRenderer } from '@/core/types';
	import type {
		ArcDirection,
		NodeBadgeSettings,
		FlowDirection,
		FlowEdgeStyle,
		FlowRelationRule,
		GraphQuery,
		LayoutNodeSort,
		LayoutSortDirection,
		PlanarRendererKind,
		ViewMode,
	} from '@/core/types';

	let {
		app,
		nodeBadges,
		onNodeBadges,
		mode,
		renderer,
		fadeDistance,
		labelDensity,
		cubeFaceOpacity,
		mergeReciprocalEdges = false,
		onMergeReciprocalEdges,
		parallelEdgeStyle = 'curve',
		onParallelEdgeStyle,
		cubeSize,
		cubeFreeCamera,
		flowTextNodes,
		onFlowTextNodes,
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
		onFadeDistance,
		onLabelDensity,
		onCubeFaceOpacity,
		onCubeSize,
		onCubeFreeCamera,
		onEnableForceLayout,
		onGraphCenterForce,
		onGraphRepelForce,
		onGraphLinkForce,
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
		renderer: PlanarRendererKind;
		fadeDistance: number;
		labelDensity: number;
		cubeFaceOpacity: number;
		mergeReciprocalEdges?: boolean;
		onMergeReciprocalEdges: (value: boolean) => void;
		parallelEdgeStyle?: 'straight' | 'curve';
		onParallelEdgeStyle: (value: 'straight' | 'curve') => void;
		cubeSize: number;
		cubeFreeCamera: boolean;
		flowTextNodes: boolean;
		onFlowTextNodes: (value: boolean) => void;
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
		onFadeDistance: (value: number) => void;
		onLabelDensity: (value: number) => void;
		onCubeFaceOpacity: (value: number) => void;
		onCubeSize: (value: number) => void;
		onCubeFreeCamera: (value: boolean) => void;
		onEnableForceLayout: (value: boolean) => void;
		onGraphCenterForce: (value: number) => void;
		onGraphRepelForce: (value: number) => void;
		onGraphLinkForce: (value: number) => void;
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
	let arcDetailsOpen = $state(true);
	let sortOpen = $state(true);

	type ModeSettingVisibility = {
		graphLayout: boolean;
		graph3dLayout: boolean;
		graphForces: boolean;
		flowLayout: boolean;
		arcLayout: boolean;
		sort: boolean;
		sigmaDisplay: boolean;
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
			sigmaDisplay: true,
			cubeDisplay: false,
		},
		'graph-3d': {
			graphLayout: false,
			graph3dLayout: true,
			graphForces: false,
			flowLayout: false,
			arcLayout: false,
			sort: false,
			sigmaDisplay: false,
			cubeDisplay: false,
		},
		cube: {
			graphLayout: false,
			graph3dLayout: false,
			graphForces: false,
			flowLayout: false,
			arcLayout: false,
			sort: false,
			sigmaDisplay: false,
			cubeDisplay: true,
		},
		free: {
			graphLayout: false,
			graph3dLayout: false,
			graphForces: false,
			flowLayout: false,
			arcLayout: false,
			sort: false,
			sigmaDisplay: true,
			cubeDisplay: false,
		},
		flow: {
			graphLayout: false,
			graph3dLayout: false,
			graphForces: false,
			flowLayout: true,
			arcLayout: false,
			sort: false,
			sigmaDisplay: true,
			cubeDisplay: false,
		},
		arc: {
			graphLayout: false,
			graph3dLayout: false,
			graphForces: false,
			flowLayout: false,
			arcLayout: true,
			sort: true,
			sigmaDisplay: true,
			cubeDisplay: false,
		},
		'hierarchical-edge-bundling': {
			graphLayout: false,
			graph3dLayout: false,
			graphForces: false,
			flowLayout: false,
			arcLayout: false,
			sort: true,
			sigmaDisplay: true,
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
	const ARC_DIRECTION_OPTIONS: Array<{
		value: ArcDirection;
		label: string;
	}> = [
		{ value: 'right', label: 'Right' },
		{ value: 'left', label: 'Left' },
		{ value: 'up', label: 'Up' },
		{ value: 'down', label: 'Down' },
	];
	const FLOW_DIRECTION_OPTIONS: Array<{
		value: FlowDirection;
		label: string;
	}> = [
		{ value: 'LR', label: 'LR' },
		{ value: 'RL', label: 'RL' },
		{ value: 'TD', label: 'TD' },
		{ value: 'DT', label: 'DT' },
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

<section>
	<header><h3>Graph settings</h3></header>

	{#if mode === 'graph' || mode === 'free'}
		<SettingsSection title="Edges">
			<ToggleSetting
				label="Merge reciprocal links"
				description="Combine matching related links and next / prerequisite pairs with the same style."
				value={mergeReciprocalEdges}
				onChange={onMergeReciprocalEdges}
			/>
			{#if mode === 'graph' && renderer === 'sigma'}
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
	<SettingsSection title="Query" bind:open={queryOpen}>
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
	{#if settingsVisibility.graphLayout}
		<SettingsSection title="Layout" bind:open={layoutOpen}>
			<DropdownSetting
				label="Algorithm"
				description={networkLayout === 'multilevel-stress'
					? 'Experimental: repeatable initial layout without saved positions.'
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
					label="Stable"
					description="Experimental: starts ForceAtlas2 from fixed initial conditions."
					value={stableLayout}
					onChange={onStableLayout}
				/>
			{/if}
			<ToggleSetting
				label="Force layout"
				description="Let the network settle naturally and pull nearby nodes along when dragging."
				value={enableForceLayout}
				onChange={onEnableForceLayout}
			/>
			<SliderSetting
				label="Link distance"
				value={graphLinkDistance}
				min={50}
				max={800}
				step={10}
				format={(value) => `${Math.round(value)}`}
				onChange={onGraphLinkDistance}
				onCommit={onGraphLinkDistance}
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
					tooltip="Reset forces"
					ariaLabel="Reset forces"
					onClick={onResetGraphForces}
				/>
			{/snippet}
			<SliderSetting
				label="Center force"
				tooltip="Higher values keep the graph more compact."
				value={graphCenterForce}
				min={0}
				max={5}
				step={0.05}
				format={(value) => formatCompact(value, 2)}
				onChange={onGraphCenterForce}
				onCommit={onGraphCenterForce}
			/>
			<SliderSetting
				label="Repel force"
				tooltip="Higher values spread nearby nodes apart. Start with link distance to adjust spacing."
				value={graphRepelForce}
				min={0}
				max={20}
				step={0.1}
				format={(value) => formatCompact(value, 1)}
				onChange={onGraphRepelForce}
				onCommit={onGraphRepelForce}
			/>
			<SliderSetting
				label="Link force"
				tooltip="Higher values make connected nodes respond more strongly when dragging."
				value={graphLinkForce}
				min={0}
				max={5}
				step={0.05}
				format={(value) => formatCompact(value, 2)}
				onChange={onGraphLinkForce}
				onCommit={onGraphLinkForce}
			/>
		</SettingsSection>
	{/if}
	{#if settingsVisibility.flowLayout}
		<SettingsSection title="Layout" bind:open={layoutOpen}>
			<ToggleSetting
				label="Text box nodes (experimental)"
				value={flowTextNodes}
				description="Frame each name. Text and boxes scale together; original node shapes and sizes are preserved."
				onChange={onFlowTextNodes}
			/>
			<DropdownSetting
				label="Algorithm"
				value={flowLayout}
				options={[
					{ value: 'elk', label: 'ELK' },
					{
						value: 'elk-interactive',
						label: 'ELK fully interactive',
					},
				]}
				description={flowLayout === 'elk-interactive'
					? 'Experimental: reuses automatic layouts within this session.'
					: ''}
				onChange={(value) =>
					onFlowLayout(value === 'elk-interactive' ? value : 'elk')}
			/>
			<SliderSetting
				label="Layer spacing"
				value={flowLayerSpacing}
				min={0.25}
				max={4}
				step={0.25}
				format={(value) => formatCompact(value, 2)}
				onChange={onFlowLayerSpacing}
				onCommit={onFlowLayerSpacing}
			/>
			<SliderSetting
				label="Lane spacing"
				value={flowLaneSpacing}
				min={0.25}
				max={4}
				step={0.25}
				format={(value) => formatCompact(value, 2)}
				onChange={onFlowLaneSpacing}
				onCommit={onFlowLaneSpacing}
			/>
		</SettingsSection>
	{:else if settingsVisibility.arcLayout}
		<SettingsSection title="Layout" bind:open={layoutOpen}>
			<SliderSetting
				label="Spacing"
				value={arcSpacing}
				min={0.25}
				max={4}
				step={0.25}
				format={(value) => formatCompact(value, 2)}
				onChange={onArcSpacing}
				onCommit={onArcSpacing}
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
	{#if settingsVisibility.sigmaDisplay || settingsVisibility.cubeDisplay}
		<SettingsSection title="Display" bind:open={displayOpen}>
			{#if settingsVisibility.sigmaDisplay}
				<SliderSetting
					label="Fade distance"
					value={fadeDistance}
					min={0.25}
					max={4}
					step={0.05}
					format={(value) => formatCompact(value, 2)}
					onChange={onFadeDistance}
					onCommit={onFadeDistance}
				/>
				<SliderSetting
					label="Label density"
					value={labelDensity}
					min={0}
					max={1}
					step={0.05}
					format={(value) => `${Math.round(value * 100)}%`}
					onChange={onLabelDensity}
					onCommit={onLabelDensity}
				/>
			{/if}
			{#if settingsVisibility.cubeDisplay}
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
			{/if}
		</SettingsSection>
	{/if}
	{#if mode === 'flow'}
		<SettingsSection title="Flowchart details" bind:open={flowDetailsOpen}>
			<SegmentedSetting
				label="Direction"
				value={flowDirection}
				options={FLOW_DIRECTION_OPTIONS}
				onChange={onFlowDirection}
			/>
			<DropdownSetting
				label="Line"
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
					onCommit={onFlowCornerRadius}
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
	{:else if mode === 'arc'}
		<SettingsSection title="Arc details" bind:open={arcDetailsOpen}>
			<SegmentedSetting
				label="Direction"
				value={arcDirection}
				options={ARC_DIRECTION_OPTIONS}
				onChange={onArcDirection}
			/>
		</SettingsSection>
	{/if}
	<SettingsSection title="Node badges">
		<ToggleSetting
			label="Show"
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
