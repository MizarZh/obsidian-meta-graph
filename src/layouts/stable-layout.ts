import { GraphLayoutCache } from '@/layouts/graph-layout-cache';
import { MultilevelStressLayout } from '@/layouts/multilevel-stress-layout';
import { setsEqual } from '@/core/sets';
import type {
	ArcDirection,
	ArcLabelAngle,
	ChartGroupDefinition,
	FlowDirection,
	FlowEdgeStyle,
	FlowRelationRule,
	LayoutNodeSort,
	LayoutSortDirection,
	ManualLayoutConfig,
	ViewMode,
} from '@/core/types';
import type {
	GraphPosition,
	RuntimeGraph,
} from '@/graph/model/graphology-adapter';
import { ArcLayout } from '@/layouts/arc-layout';
import {
	applyBundledFlowEdges,
	applyCurvedFlowEdges,
	applySplineFlowEdges,
	applyOrthogonalFlowEdges,
	createFlowGroupGeometriesFromGraph,
	createBundledFlowRoutes,
	ElkFlowLayout,
	type OrthogonalRouteMap,
} from '@/layouts/elk-flow-layout';
import {
	ForceAtlasLayout,
	type GraphForceSettings,
} from '@/layouts/force-layout';
import { createStableFlowGrid } from '@/layouts/stable-flow-grid';
import { routeStableFlow } from '@/layouts/stable-flow-routes';
import { placeNewFlowNodes } from '@/layouts/flow-insertion';
import type { FlowNodeFootprint } from '@/layouts/flow-node-footprints';
import {
	createGraphGroupGeometries,
	createGroupMemberHaloGeometries,
} from '@/layouts/graph-group-layout';
import { HierarchicalEdgeBundlingLayout } from '@/layouts/hierarchical-edge-bundling-layout';

import type { PlanarLayoutGeometry } from '@/layouts/planar-geometry';

export interface LayoutSnapshot extends PlanarLayoutGeometry {
	flowInteractiveHistory?: import('@/layouts/elk-flow-interactive').FlowInteractiveHistory;
	positions: Map<string, GraphPosition>;
	edgeIds: Set<string>;
	orthogonalRoutes: OrthogonalRouteMap;
	flowRelationConflictCount?: number;
}

export interface LayoutSnapshotKeyOptions {
	activeChartId?: string;
	mode: ViewMode;
	arcDirection: ArcDirection;
	nodeSort: LayoutNodeSort;
	nodeSortDirection: LayoutSortDirection;
	flowEdgeStyle: FlowEdgeStyle;
	flowDirection: FlowDirection;
}

export interface StableLayoutOptions {
	chartSwitch?: boolean;
	bypassFlowCache?: boolean;
	enableForceLayout?: boolean;
	flowLayout?: import('@/core/types').FlowLayoutKind;
	networkLayout?: import('@/core/types').NetworkLayoutKind;
	yieldControl?: () => Promise<void>;
	stableLayout?: boolean;
	mode: ViewMode;
	forceLayout: boolean;
	graphSpacing: number;
	graphForceSettings: GraphForceSettings;
	flowEdgeStyle: FlowEdgeStyle;
	flowDirection: FlowDirection;
	flowRelationRules?: FlowRelationRule[];
	flowLayerSpacing: number;
	flowLaneSpacing: number;
	flowCornerRadius?: number;
	flowNodeFootprints?: ReadonlyMap<string, FlowNodeFootprint>;
	flowTitleTextWidths?: ReadonlyMap<string, number>;
	arcSpacing: number;
	arcDirection: ArcDirection;
	arcLabelAngle: ArcLabelAngle;
	nodeSort: LayoutNodeSort;
	nodeSortDirection: LayoutSortDirection;
	groups?: readonly ChartGroupDefinition[];
	groupByNode?: ReadonlyMap<string, string>;
	useLayoutWorker?: boolean;
	isStale?: () => boolean;
}

interface StableLayoutContext {
	graph: RuntimeGraph;
	snapshot: LayoutSnapshot;
	newNodeIds: string[];
	options: StableLayoutOptions;
	firstLayout: boolean;
	currentEdgeIds: Set<string>;
}

type StableLayoutStrategy = (context: StableLayoutContext) => Promise<void>;

const LAYOUT_STRATEGIES: Record<ViewMode, StableLayoutStrategy> = {
	graph: applyGraphLayout,
	'graph-3d': applyGraph3DLayout,
	cube: applyCubeLayout,
	free: applyFreeLayout,
	flow: applyFlowLayout,
	arc: applyArcLayout,
	'hierarchical-edge-bundling': applyHierarchicalEdgeBundlingLayout,
};

export function createLayoutSnapshot(): LayoutSnapshot {
	return {
		positions: new Map(),
		edgeIds: new Set(),
		orthogonalRoutes: createOrthogonalRouteMap(),
		groupGeometries: [],
		flowRelationConflictCount: 0,
	};
}

const graphCaches = new WeakMap<LayoutSnapshot, GraphLayoutCache>();

export class LayoutSnapshotStore {
	private readonly graphCache = new GraphLayoutCache();
	private readonly snapshots = new Map<string, LayoutSnapshot>();

	get(options: LayoutSnapshotKeyOptions): LayoutSnapshot {
		const key = getLayoutSnapshotKey(options);
		let snapshot = this.snapshots.get(key);
		if (!snapshot) {
			snapshot = createLayoutSnapshot();
			this.snapshots.set(key, snapshot);
			if (options.mode === 'graph')
				graphCaches.set(snapshot, this.graphCache);
		}

		return snapshot;
	}
}

// Only a completed solve is a reusable baseline. Keep the inputs, never a
// runtime graph or a second copy of the positions edited by dragging and D3.
const solvedInputs = new WeakMap<LayoutSnapshot, string>();

function chartLayoutInputs(
	graph: RuntimeGraph,
	options: StableLayoutOptions,
): string | undefined {
	const flow = options.mode === 'flow';
	if (
		flow
			? options.flowLayout === 'elk-interactive' ||
				options.flowLayout === 'stable-layered'
			: options.mode !== 'graph' ||
				options.stableLayout ||
				options.networkLayout === 'multilevel-stress'
	)
		return;
	return JSON.stringify([
		options.mode,
		flow
			? [
					options.flowLayout,
					options.flowDirection,
					options.flowEdgeStyle,
					options.flowRelationRules,
					options.flowLayerSpacing,
					options.flowLaneSpacing,
					options.flowCornerRadius,
					...(options.flowTitleTextWidths ?? []),
				]
			: [
					options.graphSpacing,
					// Drag response and spring back only affect future gestures.
					options.graphForceSettings.centerForce,
					options.graphForceSettings.repelForce,
					options.graphForceSettings.linkForce,
					options.graphForceSettings.linkDistance,
					options.enableForceLayout,
				],
		options.groups,
		graph.mapNodes((id, node) => [
			id,
			node.size,
			node.hidden,
			node.isBend,
			options.groupByNode?.get(id),
			flow ? options.flowNodeFootprints?.get(id) : undefined,
			!!node.flowTextBox,
		]),
		graph.mapEdges(
			(
				id,
				edge,
				source,
				target,
				_sourceNode,
				_targetNode,
				undirected,
			) => [
				id,
				source,
				target,
				undirected,
				edge.hidden,
				edge.sourcePath,
				edge.sourceField,
				edge.relation,
				'weight' in edge ? edge.weight : 1,
			],
		),
	]);
}

export async function applyStableLayout(
	graph: RuntimeGraph,
	snapshot: LayoutSnapshot,
	newNodeIds: string[],
	options: StableLayoutOptions,
): Promise<'restored' | void> {
	if (options.isStale?.()) return;
	const inputs =
		options.chartSwitch !== undefined &&
		(options.forceLayout || !snapshot.positions.size)
			? chartLayoutInputs(graph, options)
			: undefined;
	const restore =
		options.chartSwitch &&
		inputs !== undefined &&
		solvedInputs.get(snapshot) === inputs &&
		graph.everyNode((id) => {
			const position = snapshot.positions.get(id);
			return (
				!!position &&
				Number.isFinite(position.x) &&
				Number.isFinite(position.y)
			);
		});
	// Incremental changes and cancelled or failed solves invalidate the baseline.
	solvedInputs.delete(snapshot);
	snapshot.edgeRoutes = undefined;
	const context: StableLayoutContext = {
		graph,
		snapshot,
		newNodeIds,
		options: restore ? { ...options, forceLayout: false } : options,
		firstLayout: snapshot.positions.size === 0,
		currentEdgeIds: getLogicalEdgeIds(graph),
	};

	await LAYOUT_STRATEGIES[options.mode](context);
	if (options.isStale?.()) return;
	snapshotRuntimePositions(graph, snapshot.positions);
	if (inputs !== undefined) solvedInputs.set(snapshot, inputs);
	if (restore) return 'restored';
}

export function getLayoutSnapshotKey(
	options: LayoutSnapshotKeyOptions,
): string {
	if (options.mode === 'arc') {
		return `${options.activeChartId}-arc-${options.arcDirection}-${options.nodeSort}-${options.nodeSortDirection}`;
	}

	if (options.mode === 'hierarchical-edge-bundling') {
		return `${options.activeChartId}-hierarchical-edge-bundling-${options.nodeSort}-${options.nodeSortDirection}`;
	}

	if (options.mode === 'flow') {
		return `${options.activeChartId}-flow-${options.flowEdgeStyle}-${options.flowDirection}`;
	}

	return `${options.activeChartId}-${options.mode}`;
}

export function hydrateManualLayoutPositions(
	snapshot: LayoutSnapshot,
	mode: ViewMode,
	manualLayout: ManualLayoutConfig,
): void {
	if (mode !== 'free' && mode !== 'cube') {
		return;
	}

	for (const [nodeId, placement] of Object.entries(manualLayout.nodes)) {
		snapshot.positions.set(nodeId, { x: placement.x, y: placement.y });
	}
}

export function getLogicalEdgeIds(graph: RuntimeGraph): Set<string> {
	return new Set(
		graph.edges().filter((edge) => !graph.getEdgeAttribute(edge, 'hidden')),
	);
}

async function applyArcLayout({
	graph,
	snapshot,
	currentEdgeIds,
	options,
}: StableLayoutContext): Promise<void> {
	const layout = new ArcLayout(
		options.arcSpacing,
		options.arcDirection,
		options.nodeSort,
		options.nodeSortDirection,
		options.arcLabelAngle,
		options.groups,
		options.groupByNode,
	);
	await layout.apply(graph);
	snapshot.groupGeometries = layout.getGroupGeometries();
	snapshot.edgeRoutes = layout.getEdgeRoutes();
	snapshot.edgeIds = currentEdgeIds;
	snapshot.orthogonalRoutes = createOrthogonalRouteMap();
}

async function applyHierarchicalEdgeBundlingLayout({
	graph,
	snapshot,
	currentEdgeIds,
	options,
}: StableLayoutContext): Promise<void> {
	const layout = new HierarchicalEdgeBundlingLayout(
		1,
		options.nodeSort,
		options.nodeSortDirection,
		options.groups,
		options.groupByNode,
	);
	await layout.apply(graph);
	snapshot.groupGeometries = layout.getGroupGeometries();
	snapshot.edgeRoutes = layout.getEdgeRoutes();
	snapshot.edgeIds = currentEdgeIds;
	snapshot.orthogonalRoutes = createOrthogonalRouteMap();
}

async function applyFlowLayout(context: StableLayoutContext): Promise<void> {
	const {
		graph,
		snapshot,
		newNodeIds,
		options,
		firstLayout,
		currentEdgeIds,
	} = context;
	const flowEdgesChanged = !setsEqual(currentEdgeIds, snapshot.edgeIds);
	const interactive = options.flowLayout === 'elk-interactive';
	const stable = options.flowLayout === 'stable-layered';
	const needsFlowLayout =
		!stable && (options.forceLayout || firstLayout || interactive);

	if (needsFlowLayout) {
		const layout = new ElkFlowLayout(
			options.flowEdgeStyle,
			options.flowDirection,
			options.flowLayerSpacing,
			options.flowLaneSpacing,
			options.flowRelationRules,
			options.groups,
			options.groupByNode,
			options.flowCornerRadius ?? 0,
			options.flowNodeFootprints,
			options.flowTitleTextWidths,
			{
				interactive,
				fast: options.flowLayout === 'elk-fast',
				bypassCache: options.bypassFlowCache,
				previous: interactive
					? snapshot.flowInteractiveHistory
					: undefined,
				isStale: options.isStale,
			},
		);
		await layout.apply(graph);
		if (options.isStale?.()) return;
		snapshot.flowInteractiveHistory = layout.getInteractiveHistory();
		snapshot.flowRelationConflictCount = layout.getConflictCount();
		snapshot.groupGeometries = layout.getGroupGeometries();
		snapshot.edgeIds = currentEdgeIds;
		const baseRoutes = layout.getOrthogonalRoutes();
		if (options.flowEdgeStyle === 'orthogonal') {
			snapshot.orthogonalRoutes = baseRoutes;
			snapshot.edgeRoutes = layout.getEdgeRoutes();
		} else if (
			options.flowEdgeStyle === 'curve' ||
			options.flowEdgeStyle === 'spline'
		) {
			snapshot.orthogonalRoutes = baseRoutes;
			snapshot.edgeRoutes = layout.getEdgeRoutes();
		} else if (options.flowEdgeStyle === 'bundled') {
			snapshot.orthogonalRoutes = createBundledFlowRoutes(
				graph,
				baseRoutes,
				options.flowDirection,
				options.flowNodeFootprints,
			);
			snapshot.edgeRoutes = applyBundledFlowEdges(
				graph,
				snapshot.orthogonalRoutes,
				options.flowCornerRadius ?? 0,
				options.flowDirection,
			);
		} else {
			snapshot.orthogonalRoutes = createOrthogonalRouteMap();
		}
	} else {
		snapshot.flowInteractiveHistory = undefined;
		if (stable) {
			// The result must not depend on which note arrived last, or on a
			// previous ELK layout/drag left in this view's snapshot.
			const grid = createStableFlowGrid(graph, options);
			// Keep only cross-branch weights, keyed before routing splits edges.
			// Grid units keep the effect independent of orientation and zoom.
			const weights = new Map<string, number>();
			graph.forEachEdge((id, _, source, target) => {
				const a = grid.cells.get(source);
				const b = grid.cells.get(target);
				if (
					a?.branch === undefined ||
					b?.branch === undefined ||
					a.branch === b.branch
				)
					return;
				const distance = Math.hypot(
					(a.cross - b.cross) / grid.step,
					a.layer - b.layer,
				);
				weights.set(id, 0.5 + 0.5 * Math.min(1, distance / 20));
			});
			graph.setAttribute('flowBranchWeights', weights);
			if (Number.isFinite(grid.minSpacing))
				graph.setAttribute('flowMinSpacing', grid.minSpacing);
			for (const cell of grid.cells.values()) {
				graph.mergeNodeAttributes(
					cell.id,
					grid.point(cell.primary, cell.cross),
				);
			}
			snapshot.flowRelationConflictCount = grid.conflictCount;
			snapshot.groupGeometries = grid.groups;
			snapshot.orthogonalRoutes =
				options.flowEdgeStyle === 'straight'
					? createOrthogonalRouteMap()
					: routeStableFlow(
							graph,
							grid,
							options.flowEdgeStyle === 'spline',
						);
			snapshot.positions.clear();
			snapshot.edgeIds = currentEdgeIds;
		} else {
			placeNewFlowNodes(graph, snapshot.positions, newNodeIds, {
				flowRelationRules: options.flowRelationRules,
				flowDirection: options.flowDirection,
				flowLayerSpacing: options.flowLayerSpacing,
				flowLaneSpacing: options.flowLaneSpacing,
			});
		}
		if (options.flowEdgeStyle === 'orthogonal') {
			snapshot.edgeRoutes = applyOrthogonalFlowEdges(
				graph,
				snapshot.orthogonalRoutes,
				options.flowCornerRadius ?? 0,
				options.flowDirection,
			);
		} else if (options.flowEdgeStyle === 'spline') {
			snapshot.edgeRoutes = applySplineFlowEdges(
				graph,
				snapshot.orthogonalRoutes,
				options.flowDirection,
			);
		} else if (options.flowEdgeStyle === 'curve') {
			snapshot.edgeRoutes = applyCurvedFlowEdges(
				graph,
				snapshot.orthogonalRoutes,
				options.flowDirection,
			);
		} else if (options.flowEdgeStyle === 'bundled') {
			if (stable || flowEdgesChanged) {
				snapshot.orthogonalRoutes = createBundledFlowRoutes(
					graph,
					snapshot.orthogonalRoutes,
					options.flowDirection,
					options.flowNodeFootprints,
				);
			}
			snapshot.edgeRoutes = applyBundledFlowEdges(
				graph,
				snapshot.orthogonalRoutes,
				options.flowCornerRadius ?? 0,
				options.flowDirection,
			);
		}
		if (stable) return;
		const previousGroups = new Map(
			snapshot.groupGeometries.map((item) => [item.groupId, item]),
		);
		snapshot.groupGeometries = createFlowGroupGeometriesFromGraph(
			graph,
			options.groups ?? [],
			options.groupByNode ?? new Map(),
		).map((geometry) => {
			const previous = previousGroups.get(geometry.groupId);
			// Edge-only refresh must retain the actual ELK title reservation.
			if (
				previous?.kind === 'flow-container' &&
				previous.nodeIds.length === geometry.nodeIds.length &&
				geometry.nodeIds.every((id) => previous.nodeIds.includes(id))
			) {
				return {
					...previous,
					name: geometry.name,
					color: geometry.color,
				};
			}
			return geometry;
		});
	}

	if (flowEdgesChanged) {
		snapshot.edgeIds = currentEdgeIds;
	}
}

async function applyFreeLayout({
	graph,
	snapshot,
	currentEdgeIds,
	options,
}: StableLayoutContext): Promise<void> {
	snapshot.edgeIds = currentEdgeIds;
	snapshot.orthogonalRoutes = createOrthogonalRouteMap();
	snapshot.groupGeometries = createGroupMemberHaloGeometries(
		graph,
		options.groups ?? [],
		options.groupByNode ?? new Map(),
	);
}

async function applyGraphLayout({
	graph,
	snapshot,
	options,
	firstLayout,
	currentEdgeIds,
}: StableLayoutContext): Promise<void> {
	const stress = options.networkLayout === 'multilevel-stress';
	let cache = graphCaches.get(snapshot);
	if ((stress || options.stableLayout) && !cache) {
		cache = new GraphLayoutCache();
		graphCaches.set(snapshot, cache);
	}
	const key =
		stress || options.stableLayout ? cache?.key(graph, options) : undefined;
	const reused = !options.forceLayout && key && cache?.restore(graph, key);
	if (!reused) {
		if (stress) {
			await new MultilevelStressLayout(
				options.graphSpacing,
				options.graphForceSettings.linkDistance,
				options.groupByNode,
				options.isStale,
				options.yieldControl,
				{ groups: options.groups },
			).apply(graph);
			if (options.isStale?.()) return;
		} else if (options.stableLayout || firstLayout || options.forceLayout) {
			await new ForceAtlasLayout(
				options.graphSpacing,
				options.graphForceSettings,
				options.groupByNode,
				options.useLayoutWorker,
				options.isStale,
				{
					stable: options.stableLayout,
					yieldControl: options.yieldControl,
				},
			).apply(graph);
			if (options.isStale?.()) return;
		}
		if (key) cache?.save(graph, key);
	}
	snapshot.groupGeometries = createGraphGroupGeometries(
		graph,
		options.groups ?? [],
		options.groupByNode ?? new Map(),
	);
	snapshot.edgeIds = currentEdgeIds;
	snapshot.orthogonalRoutes = createOrthogonalRouteMap();
}

async function applyGraph3DLayout({
	snapshot,
	currentEdgeIds,
}: StableLayoutContext): Promise<void> {
	snapshot.edgeIds = currentEdgeIds;
}

async function applyCubeLayout({
	snapshot,
	currentEdgeIds,
}: StableLayoutContext): Promise<void> {
	snapshot.edgeIds = currentEdgeIds;
	snapshot.orthogonalRoutes = createOrthogonalRouteMap();
}

function snapshotRuntimePositions(
	graph: RuntimeGraph,
	positions: Map<string, GraphPosition>,
): void {
	graph.forEachNode((nodeId, attributes) => {
		if (!attributes.isBend) {
			positions.set(nodeId, { x: attributes.x, y: attributes.y });
		}
		graph.setNodeAttribute(nodeId, 'fixed', false);
	});
}

function createOrthogonalRouteMap(): OrthogonalRouteMap {
	return new Map();
}
