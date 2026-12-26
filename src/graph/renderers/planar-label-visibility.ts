import { DEFAULT_LABEL_DENSITY } from '@/workspace/meta-graph/constants';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';

export interface PlanarLabelVisibilityOptions {
	labelDensity: number;
	forceLabels: boolean;
	nodeCapacity?: number;
}

export interface PlanarLabelVisibility {
	nodeIds: ReadonlySet<string>;
	edgeIds: ReadonlySet<string>;
}

export interface PlanarLabelVisibilityIndex {
	nodeIdsByPriority: readonly string[];
	textBoxNodeIds?: readonly string[];
	edgeIds: readonly string[];
	forcedEdgeIds: readonly string[];
}

export function resolvePlanarLabelVisibility(
	graph: RuntimeGraph,
	options: PlanarLabelVisibilityOptions,
): PlanarLabelVisibility {
	return resolvePlanarLabelVisibilityFromIndex(
		createPlanarLabelVisibilityIndex(graph),
		options,
	);
}

export function createPlanarLabelVisibilityIndex(
	graph: RuntimeGraph,
): PlanarLabelVisibilityIndex {
	const edgeIds: string[] = [];
	const forcedEdgeIds: string[] = [];
	graph.forEachEdge((edgeId, attributes) => {
		if (attributes.hidden || !attributes.label) return;
		edgeIds.push(edgeId);
		if (attributes.forceLabel) forcedEdgeIds.push(edgeId);
	});
	return {
		textBoxNodeIds: graph.filterNodes(
			(_id, node) => !!node.flowTextBox && !node.hidden && !node.isBend,
		),
		nodeIdsByPriority: graph
			.mapNodes((nodeId, attributes) => ({
				id: nodeId,
				attributes,
				degree: graph.degree(nodeId),
			}))
			.filter(
				({ attributes }) =>
					!attributes.hidden &&
					!attributes.isBend &&
					Boolean(attributes.label),
			)
			.sort((left, right) => {
				if (
					Boolean(left.attributes.isPrimary) !==
					Boolean(right.attributes.isPrimary)
				) {
					return left.attributes.isPrimary ? -1 : 1;
				}
				if (left.attributes.size !== right.attributes.size) {
					return right.attributes.size - left.attributes.size;
				}
				if (left.degree !== right.degree)
					return right.degree - left.degree;
				return left.id.localeCompare(right.id);
			})
			.map(({ id }) => id),
		edgeIds,
		forcedEdgeIds,
	};
}

export function resolvePlanarLabelVisibilityFromIndex(
	index: PlanarLabelVisibilityIndex,
	options: PlanarLabelVisibilityOptions,
): PlanarLabelVisibility {
	const density = Math.min(1, Math.max(0, finiteOr(options.labelDensity, 1)));
	const candidates = index.nodeIdsByPriority;
	const capacity = Number.isFinite(options.nodeCapacity)
		? Math.max(0, Math.floor(options.nodeCapacity ?? 0))
		: candidates.length;
	// Let collision detection decide which titles fit in small neighborhoods.
	// Keep explicit lower densities (including zero) and hard budgets intact.
	const candidateDensity =
		candidates.length <= 12 && density >= DEFAULT_LABEL_DENSITY
			? 1
			: density;
	const nodeBudget = options.forceLabels
		? candidates.length
		: Math.min(Math.ceil(candidates.length * candidateDensity), capacity);
	const nodeIds = new Set([
		...candidates.slice(0, nodeBudget),
		...(index.textBoxNodeIds ?? []),
	]);
	const edgeIds = new Set(
		options.forceLabels ? index.edgeIds : index.forcedEdgeIds,
	);
	return { nodeIds, edgeIds };
}

function finiteOr(value: number | undefined, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value)
		? value
		: fallback;
}
