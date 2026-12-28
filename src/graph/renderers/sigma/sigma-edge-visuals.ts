import {
	type FlowBranchFade,
	type FlowShortcutState,
} from '@/graph/renderers/sigma/sigma-hover-policy';
import type { PlanarEdgeRoute } from '@/layouts/planar-geometry';
import type { FlowDirection } from '@/core/types';
import type {
	FlowRouteKind,
	RuntimeEdgeAttributes,
	RuntimeGraph,
} from '@/graph/model/graphology-adapter';
import { isCanvasParallelEdge } from '@/graph/renderers/sigma/sigma-parallel-edge-policy';
import {
	type ViewportPoint,
	distanceSquared,
} from '@/graph/renderers/sigma/sigma-route-geometry';

export interface ParallelEdgeVisual {
	kind: 'canvas';
	edgeId: string;
	runtimeEdgeIds: string[];
	source: string;
	target: string;
	attributes: RuntimeEdgeAttributes;
	directed: boolean;
}

export interface NativeEdgeSegment extends NativeEdgeSegmentDescriptor {
	attributes: RuntimeEdgeAttributes;
	directed: boolean;
}

export interface NativeEdgeVisual {
	kind: 'native';
	edgeId: string;
	source: string;
	target: string;
	attributes: RuntimeEdgeAttributes;
	directed: boolean;
	segments: NativeEdgeSegment[];
}

export type EdgeVisual = ParallelEdgeVisual | NativeEdgeVisual;

export interface NativeEdgeSegmentDescriptor {
	runtimeEdgeId: string;
	source: string;
	target: string;
}

export interface OrderedNativeEdgeSegmentDescriptor extends NativeEdgeSegmentDescriptor {
	reversed: boolean;
}

export interface ParallelEdgeLayerState {
	flowBranchFade?: FlowBranchFade;
	flowShortcuts?: FlowShortcutState;
	parallelEdgeStyle?: 'straight' | 'curve';
	localHover?: boolean;
	activeHoverNodeId?: string;
	pinnedNodeId?: string;
	forceMotionActive?: boolean;
	selectedEdgeId?: string;
	hoveredEdgeId?: string;
	selectedEdgeColor: string;
	mutedEdgeColor: string;
	background?: string;
}

/** Orders runtime segments into one logical path and records reversals. */
export function orderNativeEdgeSegments(
	segments: readonly NativeEdgeSegmentDescriptor[],
	source: string,
	target: string,
): OrderedNativeEdgeSegmentDescriptor[] {
	// Layout producers normally insert segments in path order. Avoid building
	// adjacency maps or sorting for this common hover path.
	let cursor = source;
	const inOrder = segments.every((segment, index) => {
		if (segment.source !== cursor) return false;
		cursor = segment.target;
		return cursor !== target || index === segments.length - 1;
	});
	if (inOrder && cursor === target) {
		return segments.map((segment) => ({ ...segment, reversed: false }));
	}
	const outgoing = new Map<string, NativeEdgeSegmentDescriptor[]>();
	const incoming = new Map<string, NativeEdgeSegmentDescriptor[]>();
	// Pop the smallest ID first, preserving deterministic forward-first traversal.
	for (const segment of [...segments]
		.sort((a, b) => a.runtimeEdgeId.localeCompare(b.runtimeEdgeId))
		.reverse()) {
		const forward = outgoing.get(segment.source) ?? [];
		forward.push(segment);
		outgoing.set(segment.source, forward);
		const backward = incoming.get(segment.target) ?? [];
		backward.push(segment);
		incoming.set(segment.target, backward);
	}
	const used = new Set<NativeEdgeSegmentDescriptor>();
	const take = (
		index: Map<string, NativeEdgeSegmentDescriptor[]>,
		node: string,
	) => {
		const candidates = index.get(node);
		while (candidates?.length) {
			const candidate = candidates.pop()!;
			if (!used.has(candidate)) return candidate;
		}
		return undefined;
	};
	const ordered: OrderedNativeEdgeSegmentDescriptor[] = [];
	let current = source;
	while (used.size < segments.length) {
		const forward = take(outgoing, current);
		const selected = forward ?? take(incoming, current);
		if (!selected) break;
		const reversed = !forward;
		used.add(selected);
		ordered.push({ ...selected, reversed });
		current = reversed ? selected.source : selected.target;
		if (current === target) break;
	}
	return ordered;
}

export interface EdgeVisualIndex {
	graph: RuntimeGraph;
	canvasEdgeIds: string[];
	edgeIdsByNode: Map<string, string[]>;
	edgeIdsByLogicalId: Map<string, string[]>;
}

export function createEdgeVisualIndex(graph: RuntimeGraph): EdgeVisualIndex {
	const index: EdgeVisualIndex = {
		graph,
		canvasEdgeIds: [],
		edgeIdsByNode: new Map(),
		edgeIdsByLogicalId: new Map(),
	};
	graph.forEachEdge((runtimeEdgeId, attributes, source, target) => {
		const logicalSource = attributes.logicalSource ?? source;
		const logicalTarget = attributes.logicalTarget ?? target;
		appendIndexedEdge(index.edgeIdsByNode, logicalSource, runtimeEdgeId);
		if (logicalTarget !== logicalSource) {
			appendIndexedEdge(
				index.edgeIdsByNode,
				logicalTarget,
				runtimeEdgeId,
			);
		}
		const edgeId = attributes.logicalEdgeId ?? runtimeEdgeId;
		appendIndexedEdge(index.edgeIdsByLogicalId, edgeId, runtimeEdgeId);
		if (edgeId !== runtimeEdgeId) {
			appendIndexedEdge(
				index.edgeIdsByLogicalId,
				runtimeEdgeId,
				runtimeEdgeId,
			);
		}
		if (isCanvasParallelEdge(attributes, [source, target])) {
			index.canvasEdgeIds.push(runtimeEdgeId);
		}
	});
	return index;
}

function appendIndexedEdge(
	index: Map<string, string[]>,
	key: string,
	edgeId: string,
): void {
	const edgeIds = index.get(key) ?? [];
	edgeIds.push(edgeId);
	index.set(key, edgeIds);
}

export function collectParallelEdgeVisuals(
	graph: RuntimeGraph,
	runtimeEdgeIds: readonly string[] = graph.edges(),
): ParallelEdgeVisual[] {
	const visuals = new Map<string, ParallelEdgeVisual>();
	for (const runtimeEdgeId of runtimeEdgeIds) {
		if (!graph.hasEdge(runtimeEdgeId)) continue;
		const attributes = graph.getEdgeAttributes(runtimeEdgeId);
		const source = graph.source(runtimeEdgeId);
		const target = graph.target(runtimeEdgeId);
		if (
			attributes.hidden ||
			attributes.mergedInto ||
			!isCanvasParallelEdge(attributes, [source, target])
		) {
			continue;
		}
		const logicalSource = attributes.logicalSource ?? source;
		const logicalTarget = attributes.logicalTarget ?? target;
		const edgeId = attributes.logicalEdgeId ?? runtimeEdgeId;
		const existing = visuals.get(edgeId);
		if (existing) {
			existing.runtimeEdgeIds.push(runtimeEdgeId);
			if (attributes.flowArrowSegment) {
				const label = attributes.label || existing.attributes.label;
				existing.attributes = {
					...attributes,
					label,
					forceLabel: Boolean(label),
				};
			} else if (attributes.label) {
				existing.attributes = {
					...existing.attributes,
					label: attributes.label,
					forceLabel: true,
				};
			}
			continue;
		}
		visuals.set(edgeId, {
			kind: 'canvas',
			edgeId,
			runtimeEdgeIds: [runtimeEdgeId],
			source: logicalSource,
			target: logicalTarget,
			attributes,
			directed: graph.isDirected(runtimeEdgeId),
		});
	}
	return [...visuals.values()];
}

export function collectNativeFocusEdgeVisuals(
	graph: RuntimeGraph,
	state: ParallelEdgeLayerState,
	hoveredEdgeId?: string,
	index?: EdgeVisualIndex,
): NativeEdgeVisual[] {
	const visuals = new Map<string, NativeEdgeVisual>();
	for (const runtimeEdgeId of collectNativeFocusEdgeIds(
		state,
		hoveredEdgeId,
		index,
	)) {
		if (!graph.hasEdge(runtimeEdgeId)) continue;
		const attributes = graph.getEdgeAttributes(runtimeEdgeId);
		const source = graph.source(runtimeEdgeId);
		const target = graph.target(runtimeEdgeId);
		if (
			attributes.hidden ||
			isCanvasParallelEdge(attributes, [source, target])
		) {
			continue;
		}
		const edgeId = attributes.logicalEdgeId ?? runtimeEdgeId;
		const logicalSource = attributes.logicalSource ?? source;
		const logicalTarget = attributes.logicalTarget ?? target;
		const segment: NativeEdgeSegment = {
			runtimeEdgeId,
			source,
			target,
			attributes,
			directed: graph.isDirected(runtimeEdgeId),
		};
		const existing = visuals.get(edgeId);
		if (existing) {
			existing.segments.push(segment);
			if (
				isArrowEdgeType(attributes.type) &&
				!isArrowEdgeType(existing.attributes.type)
			) {
				existing.attributes = attributes;
			}
			continue;
		}
		const visual: NativeEdgeVisual = {
			kind: 'native',
			edgeId,
			source: logicalSource,
			target: logicalTarget,
			attributes,
			directed:
				segment.directed &&
				(attributes.flowArrowSegment === true ||
					isArrowEdgeType(attributes.type)),
			segments: [segment],
		};
		visuals.set(edgeId, visual);
	}
	for (const visual of visuals.values()) {
		visual.directed = visual.segments.some(
			(segment) =>
				segment.directed &&
				(segment.attributes.flowArrowSegment === true ||
					isArrowEdgeType(segment.attributes.type)),
		);
	}
	return [...visuals.values()].filter(
		(visual) =>
			getEdgeFocusPriority(
				getEdgeFocusDescriptor(visual),
				state,
				hoveredEdgeId,
			) > 0,
	);
}

function collectNativeFocusEdgeIds(
	state: ParallelEdgeLayerState,
	hoveredEdgeId: string | undefined,
	index?: EdgeVisualIndex,
): Set<string> {
	const candidateIds = new Set<string>();
	if (!index) return candidateIds;
	if (state.activeHoverNodeId) {
		for (const edgeId of index.edgeIdsByNode.get(state.activeHoverNodeId) ??
			[]) {
			candidateIds.add(edgeId);
		}
	}
	for (const edgeId of [state.selectedEdgeId, hoveredEdgeId]) {
		if (!edgeId) continue;
		for (const runtimeEdgeId of index.edgeIdsByLogicalId.get(edgeId) ??
			[]) {
			candidateIds.add(runtimeEdgeId);
		}
	}
	return candidateIds;
}

export interface EdgeFocusDescriptor {
	mergedReverse?: string;
	edgeId: string;
	source: string;
	target: string;
	logicalEdgeId?: string;
	logicalSource?: string;
	logicalTarget?: string;
}

export function getEdgeFocusDescriptor(
	visual: EdgeVisual,
): EdgeFocusDescriptor {
	return {
		edgeId: visual.edgeId,
		source: visual.source,
		target: visual.target,
		logicalEdgeId: visual.attributes.logicalEdgeId,
		mergedReverse: visual.attributes.mergedReverse,
		logicalSource: visual.attributes.logicalSource,
		logicalTarget: visual.attributes.logicalTarget,
	};
}

export function getEdgeFocusPriority(
	visual: EdgeFocusDescriptor,
	state: Pick<
		ParallelEdgeLayerState,
		'activeHoverNodeId' | 'pinnedNodeId' | 'selectedEdgeId'
	>,
	hoveredEdgeId?: string,
): number {
	if (edgeMatchesId(visual, state.selectedEdgeId)) return 3;
	if (isEdgeHoverActive(visual, state, hoveredEdgeId)) return 2;
	if (isEdgeConnectedToNode(visual, state.activeHoverNodeId)) return 1;
	return 0;
}

export function isEdgeHoverActive(
	visual: EdgeFocusDescriptor,
	state: Pick<ParallelEdgeLayerState, 'pinnedNodeId'>,
	hoveredEdgeId?: string,
): boolean {
	return Boolean(
		edgeMatchesId(visual, hoveredEdgeId) &&
		(!state.pinnedNodeId ||
			isEdgeConnectedToNode(visual, state.pinnedNodeId)),
	);
}

export function edgeMatchesId(
	visual: EdgeFocusDescriptor,
	edgeId?: string,
): boolean {
	return Boolean(
		edgeId &&
		(visual.edgeId === edgeId ||
			visual.logicalEdgeId === edgeId ||
			visual.mergedReverse === edgeId),
	);
}

export function isEdgeConnectedToNode(
	visual: EdgeFocusDescriptor,
	nodeId?: string,
): boolean {
	return Boolean(
		nodeId &&
		(visual.source === nodeId ||
			visual.target === nodeId ||
			visual.logicalSource === nodeId ||
			visual.logicalTarget === nodeId),
	);
}

export function isArrowEdgeType(type: string): boolean {
	return type === 'arrow' || type.endsWith('-arrow');
}

export interface FlowRouteCandidate {
	logicalEdgeId: string;
	lane: number;
	route: readonly ViewportPoint[];
	kind: FlowRouteKind;
	direction?: FlowDirection;
}

/**
 * Reads the logical route saved by the Flow layout. A parallel group uses the
 * route closest to its center lane so Canvas only adds a small screen-space
 * offset instead of reproducing ELK's per-edge port spacing.
 */
export function readLogicalFlowRoute(
	graph: RuntimeGraph,
	visual: ParallelEdgeVisual,
	index: ReadonlyMap<string, FlowRouteCandidate>,
): FlowRouteCandidate | undefined {
	const groupKey = visual.attributes.parallelGroupKey;
	const candidate = index.get(groupKey ?? visual.edgeId);
	if (!candidate || candidate.route.length < 2) {
		return undefined;
	}

	const source = graph.getNodeAttributes(visual.source);
	const target = graph.getNodeAttributes(visual.target);
	const first = candidate.route[0];
	const last = candidate.route.at(-1);
	if (!first || !last) {
		return undefined;
	}
	const forwardDistance =
		distanceSquared(first, source) + distanceSquared(last, target);
	const reverseDistance =
		distanceSquared(first, target) + distanceSquared(last, source);
	return reverseDistance < forwardDistance
		? { ...candidate, route: [...candidate.route].reverse() }
		: candidate;
}

export function collectFlowRouteIndex(
	graph: RuntimeGraph,
	paths?: ReadonlyMap<string, PlanarEdgeRoute>,
): Map<string, FlowRouteCandidate> {
	const index = new Map<string, FlowRouteCandidate>();
	graph.forEachEdge((runtimeEdgeId, attributes) => {
		const base = paths?.get(runtimeEdgeId)?.parallelPath;
		const kind = base?.kind ?? attributes.flowRouteKind;
		const points = base?.points ?? attributes.flowRoute;
		// Layout routes outlive visibility changes. Timeline playback reuses this
		// index, so hidden edges must retain their curve geometry as well.
		// Actual drawing and picking still filter hidden edges separately.
		if (!kind || !points?.length) {
			return;
		}
		const logicalEdgeId = attributes.logicalEdgeId ?? runtimeEdgeId;
		const key = attributes.parallelGroupKey ?? logicalEdgeId;
		const candidate: FlowRouteCandidate = {
			logicalEdgeId,
			lane: Math.abs(attributes.parallelLane ?? 0),
			route: points,
			kind,
			direction: base?.direction ?? attributes.flowRouteDirection,
		};
		const existing = index.get(key);
		if (
			!existing ||
			candidate.lane < existing.lane ||
			(candidate.lane === existing.lane &&
				candidate.logicalEdgeId.localeCompare(existing.logicalEdgeId) <
					0)
		) {
			index.set(key, candidate);
		}
	});
	return index;
}
