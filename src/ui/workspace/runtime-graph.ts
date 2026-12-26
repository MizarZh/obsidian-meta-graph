import { assignParallelEdgeLanes } from '@/graph/model/parallel-edges';
import { hasFlowTextNodes } from '@/ui/workspace/graph-settings';
import { createFlowTextBox } from '@/graph/flow-text-box';
import { applyGraphTrace } from '@/ui/workspace/graph-trace';
import { resolveRuntimeLinkStyle } from '@/graph/styles/runtime-link-style';
import type {
	GraphProjection,
	KnowledgeNode,
	WorkspaceState,
} from '@/core/types';
import {
	getActiveDefaultLinkArrowSize,
	getActiveDefaultLinkStyle,
	getActiveDefaultLinkArrowStyle,
	getActiveDefaultLinkOpacity,
	getActiveDefaultNodeStyle,
	getActiveLinkStyleRules,
	getActiveNodeStyleRules,
	getActivePlainLinkArrowStyle,
	getActivePlainLinkArrowSize,
	getActivePlainLinkOpacity,
	getActivePlainLinkStyle,
	getActiveUnresolvedNodeStyle,
	getActiveUnresolvedLinkArrowStyle,
	getActiveUnresolvedLinkArrowSize,
	getActiveUnresolvedLinkOpacity,
	getActiveUnresolvedLinkStyle,
} from '@/graph/styles/active-styles';
import {
	GraphologyAdapter,
	getEdgeType,
	type GraphPosition,
	type RuntimeGraph,
} from '@/graph/model/graphology-adapter';
import type { GraphPalette } from '@/graph/styles/graph-styles';
import { resolveNodeStyleContexts } from '@/graph/styles/node-style-context';
import {
	resolveNodeStyle,
	type NodeStyleContext,
} from '@/graph/styles/style-rules';

interface RuntimeVisibilityIndex {
	revision: number;
	edgeIdsByNode: ReadonlyMap<string, readonly string[]>;
}

export interface RuntimeVisibilityChanges {
	nodeIds: string[];
	edgeIds: string[];
}

const visibilityIndexes = new WeakMap<RuntimeGraph, RuntimeVisibilityIndex>();

// Only direct edges can be reused. Routed layouts may replace edges with
// segments, and tracing changes their opacity outside the normal style rules.
const edgeBaselines = new WeakMap<
	RuntimeGraph,
	{
		edges: GraphProjection['edges'];
		signature: string;
		visibility: number;
	}
>();

function mergeEnabled(state: WorkspaceState): boolean {
	return (
		(state.mode === 'graph' || state.mode === 'free') &&
		!!state.mergeReciprocalEdges &&
		!state.trace
	);
}

function readRuntimeStyles(
	projection: GraphProjection,
	state: WorkspaceState,
	palette: GraphPalette,
) {
	const defaultNodeStyle = getActiveDefaultNodeStyle(state, palette.node);
	const defaultLinkStyle = {
		...getActiveDefaultLinkStyle(state, palette.edge),
		arrowStyle: getActiveDefaultLinkArrowStyle(state),
		opacity: getActiveDefaultLinkOpacity(state),
		arrowSize: getActiveDefaultLinkArrowSize(state),
	};
	const plainLinkStyle = {
		...getActivePlainLinkStyle(state, palette.mutedEdge),
		arrowStyle: getActivePlainLinkArrowStyle(state),
		opacity: getActivePlainLinkOpacity(state),
		arrowSize: getActivePlainLinkArrowSize(state),
	};
	const unresolvedNodeStyle = getActiveUnresolvedNodeStyle(
		state,
		palette.mutedNode,
	);
	const unresolvedLinkStyle = {
		...getActiveUnresolvedLinkStyle(state, palette.mutedEdge),
		arrowStyle: getActiveUnresolvedLinkArrowStyle(state),
		opacity: getActiveUnresolvedLinkOpacity(state),
		arrowSize: getActiveUnresolvedLinkArrowSize(state),
	};
	const nodeRules = getActiveNodeStyleRules(state);
	const linkRules = getActiveLinkStyleRules(state);

	const nodeStyleContexts = nodeRules.some((rule) => rule.field === 'group')
		? resolveNodeStyleContexts(projection.nodes, state.grouping)
		: undefined;
	const edgeSignature =
		!state.trace && (state.mode === 'graph' || state.mode === 'free')
			? JSON.stringify([
					mergeEnabled(state),
					defaultLinkStyle,
					plainLinkStyle,
					unresolvedLinkStyle,
					linkRules,
					palette.edge,
				])
			: undefined;
	return {
		defaultNodeStyle,
		defaultLinkStyle,
		plainLinkStyle,
		unresolvedNodeStyle,
		unresolvedLinkStyle,
		nodeRules,
		linkRules,
		nodeStyleContexts,
		edgeSignature,
	};
}

function rememberEdgeStyles(
	graph: RuntimeGraph,
	projection: GraphProjection,
	signature: string | undefined,
) {
	if (signature === undefined) edgeBaselines.delete(graph);
	else
		edgeBaselines.set(graph, {
			edges: projection.edges,
			signature,
			visibility: runtimeVisibilityRevision(graph),
		});
}

export function createWorkspaceRuntimeGraph(
	projection: GraphProjection,
	positions: ReadonlyMap<string, GraphPosition>,
	state: WorkspaceState,
	palette: GraphPalette,
): RuntimeGraph {
	const styles = readRuntimeStyles(projection, state, palette);
	const graph = new GraphologyAdapter(
		palette,
		styles.defaultNodeStyle,
		styles.defaultLinkStyle,
		styles.nodeRules,
		styles.linkRules,
		styles.nodeStyleContexts,
		styles.plainLinkStyle,
		styles.unresolvedNodeStyle,
		styles.unresolvedLinkStyle,
	).fromProjection(projection, positions, mergeEnabled(state));
	rememberEdgeStyles(graph, projection, styles.edgeSignature);
	if (hasFlowTextNodes(state)) {
		graph.forEachNode((_id, node) => {
			node.flowTextBox = createFlowTextBox(
				node.label,
				state,
				(text) => text.length * state.labelSize * 0.6,
			);
		});
		graph.forEachEdge((_id, edge) => {
			edge.flowTextBoxEdge = true;
		});
	} else if (state.mode === 'flow') {
		graph.forEachNode((_id, node) => {
			node.flowLabel = true;
		});
	}
	applyGraphTrace(graph, projection, state.trace);
	return graph;
}

/** Return the exact color/opacity writes, or undefined when other attributes
 * may have affected geometry, visibility, routing or interaction state. */
export function syncWorkspaceRuntimeGraphStyles(
	graph: RuntimeGraph,
	projection: GraphProjection,
	state: WorkspaceState,
	palette: GraphPalette,
): string[] | undefined {
	const {
		defaultNodeStyle,
		defaultLinkStyle,
		plainLinkStyle,
		unresolvedNodeStyle,
		unresolvedLinkStyle,
		nodeRules,
		linkRules,
		nodeStyleContexts,
		edgeSignature,
	} = readRuntimeStyles(projection, state, palette);
	let visibilityChanged = false;
	let paintChanges: string[] | undefined =
		edgeSignature === undefined ? undefined : [];
	for (const node of projection.nodes) {
		if (!graph.hasNode(node.id)) {
			continue;
		}
		const style = resolveRuntimeNodeStyle(
			node,
			projection,
			nodeRules,
			defaultNodeStyle,
			unresolvedNodeStyle,
			palette,
			nodeStyleContexts?.get(node.id),
		);
		const current = graph.getNodeAttributes(node.id);
		const hidden = projection.hiddenNodeIds?.has(node.id) ?? false;
		if (current.hidden !== hidden) visibilityChanged = true;
		if (
			current.type !== style.type ||
			current.size !== style.size ||
			current.kind !== node.kind ||
			current.isEmpty !== node.isEmpty ||
			current.hidden !== hidden
		) {
			paintChanges = undefined;
		} else if (
			current.color === style.color &&
			current.opacity === style.opacity
		) {
			continue;
		}
		paintChanges?.push(node.id);
		graph.mergeNodeAttributes(node.id, {
			...style,
			kind: node.kind,
			isEmpty: node.isEmpty,
			hidden,
		});
	}

	const baseline = edgeBaselines.get(graph);
	if (
		!visibilityChanged &&
		baseline &&
		baseline.edges === projection.edges &&
		baseline.signature === edgeSignature &&
		baseline.visibility === runtimeVisibilityRevision(graph) &&
		graph.size === projection.edges.length
	)
		return paintChanges;

	const segmentsByLogicalEdge = new Map<string, string[]>();
	graph.forEachEdge((runtimeEdgeId, attributes) => {
		if (!attributes.logicalEdgeId) {
			return;
		}
		const segments =
			segmentsByLogicalEdge.get(attributes.logicalEdgeId) ?? [];
		segments.push(runtimeEdgeId);
		segmentsByLogicalEdge.set(attributes.logicalEdgeId, segments);
	});

	for (const edge of projection.edges) {
		const style = resolveRuntimeLinkStyle(
			edge,
			linkRules,
			defaultLinkStyle,
			plainLinkStyle,
			unresolvedLinkStyle,
			palette,
		);
		if (graph.hasEdge(edge.id)) {
			graph.mergeEdgeAttributes(edge.id, {
				...style,
				styleHidden: style.hidden,
				type: getEdgeType(
					style.lineStyle,
					edge.directed,
					style.arrowStyle,
				),
				kind: edge.kind,
				semantic: edge.semantic ?? edge.kind !== 'plain-link',
				hidden:
					style.hidden ||
					Boolean(projection.hiddenNodeIds?.has(edge.source)) ||
					Boolean(projection.hiddenNodeIds?.has(edge.target)),
			});
		}
		const segments = (segmentsByLogicalEdge.get(edge.id) ?? []).sort(
			(first, second) => getSegmentIndex(first) - getSegmentIndex(second),
		);
		const bundled = segments.some(
			(runtimeEdgeId) =>
				graph.getEdgeAttribute(runtimeEdgeId, 'flowLabelPlacement') ===
				'target-branch',
		);
		const labelSegment = bundled
			? Math.max(0, segments.length - 2)
			: Math.floor((segments.length - 1) / 2);
		for (const [index, runtimeEdgeId] of segments.entries()) {
			const attributes = graph.getEdgeAttributes(runtimeEdgeId);
			const target = graph.target(runtimeEdgeId);
			const isLastSegment = target === attributes.logicalTarget;
			const isArrowSegment = attributes.flowArrowSegment ?? isLastSegment;
			const type =
				edge.directed && isArrowSegment
					? getEdgeType(style.lineStyle, true, style.arrowStyle)
					: getEdgeType(style.lineStyle, false, style.arrowStyle);
			graph.mergeEdgeAttributes(runtimeEdgeId, {
				...style,
				styleHidden: style.hidden,
				type,
				label: index === labelSegment ? style.label : '',
				forceLabel: index === labelSegment && Boolean(style.label),
				hidden:
					style.hidden ||
					Boolean(projection.hiddenNodeIds?.has(edge.source)) ||
					Boolean(projection.hiddenNodeIds?.has(edge.target)),
			});
		}
	}
	graph.setAttribute('mergeReciprocalEdges', mergeEnabled(state));
	assignParallelEdgeLanes(graph);
	applyGraphTrace(graph, projection, state.trace);
	rememberEdgeStyles(graph, projection, edgeSignature);
	return undefined;
}

// Timeline updates deliberately bypass Graphology attribute events.
export function runtimeVisibilityRevision(graph: RuntimeGraph): number {
	return visibilityIndexes.get(graph)?.revision ?? 0;
}

export function prepareWorkspaceRuntimeGraphVisibilityIndex(
	graph: RuntimeGraph,
): void {
	const edgeIdsByNode = new Map<string, string[]>();
	graph.forEachEdge((edgeId, attributes, source, target) => {
		const logicalSource = attributes.logicalSource ?? source;
		const logicalTarget = attributes.logicalTarget ?? target;
		appendEdgeId(edgeIdsByNode, logicalSource, edgeId);
		if (logicalTarget !== logicalSource) {
			appendEdgeId(edgeIdsByNode, logicalTarget, edgeId);
		}
	});
	visibilityIndexes.set(graph, {
		edgeIdsByNode,
		revision: runtimeVisibilityRevision(graph),
	});
}

export function syncWorkspaceRuntimeGraphVisibility(
	graph: RuntimeGraph,
	projection: GraphProjection,
	changedNodeIds?: Iterable<string>,
): RuntimeVisibilityChanges {
	const hiddenNodeIds = projection.hiddenNodeIds ?? new Set<string>();
	const nodeIds = changedNodeIds
		? [...new Set(changedNodeIds)]
		: graph.nodes();
	const changedNodes: string[] = [];
	for (const nodeId of nodeIds) {
		if (!graph.hasNode(nodeId)) {
			continue;
		}
		const attributes = graph.getNodeAttributes(nodeId);
		const hidden = hiddenNodeIds.has(nodeId);
		if (!attributes.isBend && Boolean(attributes.hidden) !== hidden) {
			// Graphology returns the live attributes object. Mutate it silently so
			// Sigma does not treat a visibility-only update as a layout change.
			attributes.hidden = hidden;
			changedNodes.push(nodeId);
		}
	}

	let index = visibilityIndexes.get(graph);
	if (!index) {
		prepareWorkspaceRuntimeGraphVisibilityIndex(graph);
		index = visibilityIndexes.get(graph);
	}
	const edgeIds = new Set<string>();
	for (const nodeId of nodeIds) {
		for (const edgeId of index?.edgeIdsByNode.get(nodeId) ?? []) {
			edgeIds.add(edgeId);
		}
	}
	const changedEdges: string[] = [];
	for (const edgeId of edgeIds) {
		if (!graph.hasEdge(edgeId)) {
			continue;
		}
		const attributes = graph.getEdgeAttributes(edgeId);
		const source = graph.source(edgeId);
		const target = graph.target(edgeId);
		const logicalSource = attributes.logicalSource ?? source;
		const logicalTarget = attributes.logicalTarget ?? target;
		const hidden =
			Boolean(attributes.styleHidden) ||
			hiddenNodeIds.has(logicalSource) ||
			hiddenNodeIds.has(logicalTarget);
		if (attributes.hidden !== hidden) {
			attributes.hidden = hidden;
			changedEdges.push(edgeId);
		}
	}
	if (index && (changedNodes.length || changedEdges.length)) index.revision++;
	const laneChanges = changedEdges.length
		? assignParallelEdgeLanes(graph)
		: [];
	return {
		nodeIds: changedNodes,
		edgeIds: [...new Set([...changedEdges, ...laneChanges])],
	};
}

function appendEdgeId(
	edgeIdsByNode: Map<string, string[]>,
	nodeId: string,
	edgeId: string,
): void {
	const edgeIds = edgeIdsByNode.get(nodeId) ?? [];
	edgeIds.push(edgeId);
	edgeIdsByNode.set(nodeId, edgeIds);
}

function getSegmentIndex(edgeId: string): number {
	return Number(edgeId.match(/__segment_(\d+)$/u)?.[1] ?? 0);
}

function resolveRuntimeNodeStyle(
	node: KnowledgeNode,
	projection: GraphProjection,
	nodeRules: ReturnType<typeof getActiveNodeStyleRules>,
	defaultNodeStyle: ReturnType<typeof getActiveDefaultNodeStyle>,
	unresolvedNodeStyle: ReturnType<typeof getActiveUnresolvedNodeStyle>,
	palette: GraphPalette,
	context: NodeStyleContext | undefined,
): {
	color: string;
	size: number;
	opacity: number;
	type: NonNullable<ReturnType<typeof resolveNodeStyle>['shape']>;
} {
	const isPrimary = projection.primaryIds?.has(node.id) ?? false;
	const style = resolveNodeStyle(
		node,
		nodeRules,
		{
			color: defaultNodeStyle.color || palette.node,
			size: defaultNodeStyle.size,
			opacity: defaultNodeStyle.opacity,
			shape: defaultNodeStyle.shape,
		},
		context,
	);
	const resolvedStyle =
		node.kind === 'unresolved' ? unresolvedNodeStyle : style;
	return {
		color: resolvedStyle.color,
		size: isPrimary ? resolvedStyle.size * 1.2 : resolvedStyle.size,
		opacity: resolvedStyle.opacity,
		type: resolvedStyle.shape,
	};
}
