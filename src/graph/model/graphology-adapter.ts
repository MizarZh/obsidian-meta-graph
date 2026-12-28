import { hashString } from '@/core/hash';
import { resolveRuntimeLinkStyle } from '@/graph/styles/runtime-link-style';
import Graph from 'graphology';
import type {
	GraphProjection,
	FlowDirection,
	KnowledgeEdgeKind,
	KnowledgeNodeKind,
	LinkArrowStyle,
	LinkLineStyle,
	LinkStyleRule,
	NodeStyleRule,
	NodeShape,
	RelationType,
	DefaultLinkStyle,
	DefaultNodeStyle,
} from '@/core/types';
import type { GraphPalette } from '@/graph/styles/graph-styles';
import {
	resolveNodeStyle,
	type NodeStyleContext,
} from '@/graph/styles/style-rules';
import { InitialParallelEdgeLanes } from '@/graph/model/parallel-edges';

export interface GraphPosition {
	x: number;
	y: number;
}

export type FlowRouteKind = 'orthogonal' | 'rounded' | 'curve';

export interface RuntimeNodeAttributes {
	flowLabel?: boolean;
	flowTextBox?: import('@/graph/flow-text-box').FlowTextBox;
	label: string;
	kind?: KnowledgeNodeKind;
	isEmpty?: boolean;
	x: number;
	y: number;
	size: number;
	opacity?: number;
	color: string;
	path: string;
	folder: string;
	createdTime?: number;
	modifiedTime?: number;
	domains: string[];
	tags: string[];
	noteType?: string;
	isPrimary?: boolean;
	isContext?: boolean;
	hidden?: boolean;
	fixed?: boolean;
	isBend?: boolean;
	type?: NodeShape;
	labelRotation?: number;
	labelDirection?: 1 | -1;
}

export interface RuntimeEdgeAttributes {
	/** Display-only pairing. Both directed records stay in the runtime graph. */
	mergedInto?: string;
	mergedReverse?: string;
	flowTextBoxEdge?: boolean;
	relation: RelationType;
	sourcePath?: string;
	sourceField?: string;
	type: string;
	size: number;
	opacity?: number;
	color: string;
	hidden: boolean;
	styleHidden?: boolean;
	label: string;
	forceLabel: boolean;
	lineStyle: LinkLineStyle;
	arrowStyle?: LinkArrowStyle;
	arrowSize?: number;
	/** Original edge size used for arrow geometry while Sigma emphasizes a line. */
	arrowBaseSize?: number;
	kind?: KnowledgeEdgeKind;
	semantic?: boolean;
	logicalEdgeId?: string;
	logicalSource?: string;
	logicalTarget?: string;
	flowLabelPlacement?: 'middle' | 'target-branch';
	flowArrowSegment?: boolean;
	/**
	 * Base Flow route in graph coordinates. Sigma's parallel Canvas layer uses
	 * this as the single source of truth instead of rebuilding a direct
	 * source-to-target chord.
	 */
	flowRoute?: GraphPosition[];
	/** Geometry encoded by flowRoute, shared by native and parallel renderers. */
	flowRouteKind?: FlowRouteKind;
	/** Flow layout direction used to orient parallel Curve arrows. */
	flowRouteDirection?: FlowDirection;
	parallelGroupKey?: string;
	parallelLane?: number;
	parallelCount?: number;
	parallelDirection?: 1 | -1;
	/** Selects whether layout geometry or the Canvas overlay owns lane routing. */
	parallelRouteOwner?: 'layout' | 'canvas';
}

type RuntimeGraphAttributes = {
	traceActive?: boolean;
	mergeReciprocalEdges?: boolean;
	flowMinSpacing?: number;
	flowBranchWeights?: ReadonlyMap<string, number>;
};

export type RuntimeGraph = Graph<
	RuntimeNodeAttributes,
	RuntimeEdgeAttributes,
	RuntimeGraphAttributes
>;

export class GraphologyAdapter {
	constructor(
		private readonly palette: GraphPalette,
		private readonly defaultNodeStyle: Required<DefaultNodeStyle> = {
			color: palette.node,
			size: 7,
			opacity: 1,
			shape: 'circle',
		},
		private readonly defaultLinkStyle: Required<DefaultLinkStyle> = {
			color: palette.edge,
			size: 1.5,
			opacity: 1,
			lineStyle: 'solid',
			arrowStyle: 'filled',
			arrowSize: 1,
			label: '',
			showLabel: false,
			hidden: false,
		},
		private readonly nodeStyleRules: NodeStyleRule[] = [],
		private readonly linkStyleRules: LinkStyleRule[] = [],
		private readonly nodeStyleContexts: ReadonlyMap<
			string,
			NodeStyleContext
		> = new Map(),
		private readonly plainLinkStyle: Required<DefaultLinkStyle> = {
			color: palette.mutedEdge,
			size: 1,
			lineStyle: 'dashed',
			arrowStyle: 'filled',
			opacity: 1,
			arrowSize: 1,
			label: '',
			showLabel: false,
			hidden: false,
		},
		private readonly unresolvedNodeStyle: Required<DefaultNodeStyle> = {
			color: palette.mutedNode,
			size: 6,
			opacity: 1,
			shape: 'circle',
		},
		private readonly unresolvedLinkStyle: Required<DefaultLinkStyle> = {
			color: palette.mutedEdge,
			size: 1,
			lineStyle: 'dashed',
			arrowStyle: 'filled',
			opacity: 1,
			arrowSize: 1,
			label: '',
			showLabel: false,
			hidden: false,
		},
	) {}

	fromProjection(
		projection: GraphProjection,
		positions: ReadonlyMap<string, GraphPosition> = new Map(),
		mergeReciprocalEdges = false,
	): RuntimeGraph {
		const graph = new Graph<
			RuntimeNodeAttributes,
			RuntimeEdgeAttributes,
			RuntimeGraphAttributes
		>({ multi: true, type: 'mixed' });
		// Only a partially positioned graph needs a neighbor index. Both
		// initial open and a fully restored chart can avoid that extra pass.
		let initialPositionIndex: InitialPositionIndex | undefined;
		const defaults = {
			color: this.defaultNodeStyle.color || this.palette.node,
			size: this.defaultNodeStyle.size,
			opacity: this.defaultNodeStyle.opacity,
			shape: this.defaultNodeStyle.shape,
		};

		for (const node of projection.nodes) {
			const isPrimary = projection.primaryIds?.has(node.id) ?? false;
			const isContext = projection.contextIds?.has(node.id) ?? false;
			const hidden = projection.hiddenNodeIds?.has(node.id) ?? false;
			const resolvedNodeStyle =
				node.kind === 'unresolved'
					? this.unresolvedNodeStyle
					: resolveNodeStyle(
							node,
							this.nodeStyleRules,
							defaults,
							this.nodeStyleContexts.get(node.id),
						);
			const saved = positions.get(node.id);
			const position =
				saved ??
				(positions.size
					? createInitialPosition(
							node.id,
							(initialPositionIndex ??=
								createInitialPositionIndex(projection)),
							positions,
						)
					: seedPosition(node.id));
			graph.addNode(node.id, {
				label: node.title,
				kind: node.kind,
				isEmpty: node.isEmpty,
				x: position.x,
				y: position.y,
				size: isPrimary
					? resolvedNodeStyle.size * 1.2
					: resolvedNodeStyle.size,
				opacity: resolvedNodeStyle.opacity,
				color: resolvedNodeStyle.color,
				type: resolvedNodeStyle.shape,
				path: node.path,
				folder: node.folder,
				createdTime: node.createdTime,
				modifiedTime: node.modifiedTime,
				domains: node.domains,
				tags: node.tags,
				noteType: node.noteType,
				isPrimary,
				isContext,
				hidden,
				fixed: saved !== undefined,
			});
		}

		const lanes = new InitialParallelEdgeLanes();
		for (const edge of projection.edges) {
			const resolvedStyle = resolveRuntimeLinkStyle(
				edge,
				this.linkStyleRules,
				this.defaultLinkStyle,
				this.plainLinkStyle,
				this.unresolvedLinkStyle,
				this.palette,
			);
			const attributes: RuntimeEdgeAttributes = {
				relation: edge.relation,
				sourcePath: edge.sourcePath,
				sourceField: edge.sourceField,
				type: getEdgeType(
					resolvedStyle.lineStyle,
					edge.directed,
					resolvedStyle.arrowStyle,
				),
				size: resolvedStyle.size,
				opacity: resolvedStyle.opacity,
				color: resolvedStyle.color,
				label: resolvedStyle.label,
				forceLabel: Boolean(resolvedStyle.label),
				lineStyle: resolvedStyle.lineStyle,
				arrowStyle: resolvedStyle.arrowStyle,
				arrowSize: resolvedStyle.arrowSize,
				kind: edge.kind,
				semantic: edge.semantic ?? edge.kind !== 'plain-link',
				styleHidden: resolvedStyle.hidden,
				hidden:
					resolvedStyle.hidden ||
					Boolean(projection.hiddenNodeIds?.has(edge.source)) ||
					Boolean(projection.hiddenNodeIds?.has(edge.target)),
			};
			lanes.add(edge, attributes);
			if (edge.directed) {
				graph.addDirectedEdgeWithKey(
					edge.id,
					edge.source,
					edge.target,
					attributes,
				);
			} else {
				graph.addUndirectedEdgeWithKey(
					edge.id,
					edge.source,
					edge.target,
					attributes,
				);
			}
		}

		if (mergeReciprocalEdges)
			graph.setAttribute('mergeReciprocalEdges', true);
		lanes.apply(graph);

		return graph;
	}
}

export function getEdgeType(
	lineStyle: LinkLineStyle,
	directed: boolean,
	arrowStyle: LinkArrowStyle = 'filled',
): string {
	if (!directed) {
		return lineStyle === 'solid' ? 'line' : lineStyle;
	}
	if (arrowStyle === 'chevron') {
		return lineStyle === 'solid'
			? 'chevron-arrow'
			: `${lineStyle}-chevron-arrow`;
	}
	return lineStyle === 'solid' ? 'arrow' : `${lineStyle}-arrow`;
}

interface InitialPositionIndex {
	connectedIdsByNode: ReadonlyMap<string, readonly string[]>;
	titleLengthByNode: ReadonlyMap<string, number>;
	openAngleByAnchor: Map<string, number>;
}

function createInitialPositionIndex(
	projection: GraphProjection,
): InitialPositionIndex {
	const connectedIdsByNode = new Map<string, string[]>();
	for (const edge of projection.edges) {
		appendConnectedNode(connectedIdsByNode, edge.source, edge.target);
		if (edge.target !== edge.source) {
			appendConnectedNode(connectedIdsByNode, edge.target, edge.source);
		}
	}
	return {
		connectedIdsByNode,
		titleLengthByNode: new Map(
			projection.nodes.map((node) => [node.id, node.title.length]),
		),
		openAngleByAnchor: new Map(),
	};
}

function appendConnectedNode(
	connectedIdsByNode: Map<string, string[]>,
	nodeId: string,
	neighborId: string,
): void {
	const connectedIds = connectedIdsByNode.get(nodeId) ?? [];
	connectedIds.push(neighborId);
	connectedIdsByNode.set(nodeId, connectedIds);
}

function seedPosition(nodeId: string): GraphPosition {
	const angle = hashString(nodeId) * Math.PI * 2;
	return { x: Math.cos(angle), y: Math.sin(angle) };
}

function createInitialPosition(
	nodeId: string,
	index: InitialPositionIndex,
	positions: ReadonlyMap<string, GraphPosition>,
): GraphPosition {
	const connectedIds = index.connectedIdsByNode.get(nodeId) ?? [];
	const neighborId = connectedIds.find((candidate) =>
		positions.has(candidate),
	);
	const anchor = neighborId ? positions.get(neighborId) : undefined;
	if (!neighborId || !anchor) return seedPosition(nodeId);
	let angle = index.openAngleByAnchor.get(neighborId);
	if (angle === undefined) {
		angle = findOpenAngle(nodeId, neighborId, positions);
		index.openAngleByAnchor.set(neighborId, angle);
	}
	const radius =
		estimateNeighborRadius(neighborId, index) +
		estimateNodeRadius(nodeId, index) +
		0.8;
	return {
		x: anchor.x + Math.cos(angle) * radius,
		y: anchor.y + Math.sin(angle) * radius,
	};
}

function findOpenAngle(
	nodeId: string,
	anchorId: string,
	positions: ReadonlyMap<string, GraphPosition>,
): number {
	const anchor = positions.get(anchorId);
	if (!anchor) {
		return hashString(nodeId) * Math.PI * 2;
	}
	const occupiedAngles = [...positions.entries()]
		.filter(([positionedNodeId]) => positionedNodeId !== anchorId)
		.map(([, position]) =>
			Math.atan2(position.y - anchor.y, position.x - anchor.x),
		)
		.sort((left, right) => left - right);
	if (occupiedAngles.length === 0) {
		return hashString(nodeId) * Math.PI * 2;
	}

	let bestAngle = occupiedAngles[0] ?? 0;
	let bestGap = -1;
	for (let index = 0; index < occupiedAngles.length; index += 1) {
		const current = occupiedAngles[index] ?? 0;
		const next =
			index === occupiedAngles.length - 1
				? (occupiedAngles[0] ?? 0) + Math.PI * 2
				: (occupiedAngles[index + 1] ?? 0);
		const gap = next - current;
		if (gap > bestGap) {
			bestGap = gap;
			bestAngle = current + gap / 2;
		}
	}
	return bestAngle;
}

function estimateNeighborRadius(
	nodeId: string,
	index: InitialPositionIndex,
): number {
	const edgeCount = index.connectedIdsByNode.get(nodeId)?.length ?? 0;
	return 0.35 + Math.min(0.7, edgeCount * 0.08);
}

function estimateNodeRadius(
	nodeId: string,
	index: InitialPositionIndex,
): number {
	const titleLength = index.titleLengthByNode.get(nodeId) ?? 8;
	return 0.35 + Math.min(0.45, titleLength * 0.015);
}
