import type { RuntimeGraph } from '@/graph/model/graphology-adapter';

/**
 * Assigns deterministic lanes to visible logical relationships sharing endpoints.
 * Returns changed runtime edge IDs, including every segment of routed edges.
 *
 * Lanes are calculated from the canonical (lexicographically ordered) pair,
 * so opposite directed edges and undirected edges share one visual corridor
 * without accidentally being put on top of each other.
 */
export function assignParallelEdgeLanes(graph: RuntimeGraph): string[] {
	const logicalEdges = new Map<string, VisibleParallelEdgeRecord>();
	graph.forEachEdge((edgeId, attributes, source, target) => {
		const id = attributes.logicalEdgeId ?? edgeId;
		const record = logicalEdges.get(id) ?? {
			id,
			relation: attributes.relation,
			directed: false,
			source: attributes.logicalSource ?? source,
			target: attributes.logicalTarget ?? target,
			runtimeIds: [],
			visible: false,
		};
		record.runtimeIds.push(edgeId);
		record.directed ||= graph.isDirected(edgeId);
		record.visible ||= !attributes.hidden;
		logicalEdges.set(id, record);
	});
	const groups = new Map<string, VisibleParallelEdgeRecord[]>();
	const changed: string[] = [];
	for (const edge of logicalEdges.values()) {
		const [source, target] = canonicalPair(edge.source, edge.target);
		const key = `${source}\u0000${target}`;
		const visible =
			edge.visible &&
			!graph.getNodeAttribute(edge.source, 'hidden') &&
			!graph.getNodeAttribute(edge.target, 'hidden');
		if (!visible) {
			update(edge.runtimeIds, key, 0, 1, edge.source === source ? 1 : -1);
			continue;
		}
		const group = groups.get(key) ?? [];
		group.push(edge);
		groups.set(key, group);
	}
	for (const [key, group] of groups) {
		const [source] = key.split('\u0000');
		group.sort(compareParallelEdges);
		for (const [index, edge] of group.entries()) {
			update(
				edge.runtimeIds,
				key,
				index - (group.length - 1) / 2,
				group.length,
				edge.source === source ? 1 : -1,
			);
		}
	}
	return changed;

	function update(
		ids: string[],
		key: string,
		lane: number,
		count: number,
		direction: 1 | -1,
	) {
		for (const id of ids) {
			const attributes = graph.getEdgeAttributes(id);
			if (
				attributes.parallelGroupKey === key &&
				attributes.parallelLane === lane &&
				attributes.parallelCount === count &&
				attributes.parallelDirection === direction
			)
				continue;
			// Batch publication is owned by the renderer refresh, not per-edge events.
			Object.assign(attributes, {
				parallelGroupKey: key,
				parallelLane: lane,
				parallelCount: count,
				parallelDirection: direction,
			});
			changed.push(id);
		}
	}
}

export interface ParallelEdgeRouteAttributes {
	parallelLane?: number;
	parallelCount?: number;
	parallelDirection?: 1 | -1;
}

/**
 * Screen-space center distance between adjacent lanes. Keep a readable minimum
 * for thin strokes and clearance beyond the ink width for thick strokes.
 */
export function getParallelLaneStep(lineWidth = 1): number {
	const width = Number.isFinite(lineWidth) && lineWidth > 0 ? lineWidth : 1;
	return Math.max(8, width + 6);
}

export function getParallelLane(
	attributes: ParallelEdgeRouteAttributes,
): number {
	if ((attributes.parallelCount ?? 1) <= 1) {
		return 0;
	}
	return attributes.parallelLane ?? 0;
}

export function getCanonicalParallelLane(
	attributes: ParallelEdgeRouteAttributes,
): number {
	return getParallelLane(attributes) * (attributes.parallelDirection ?? 1);
}

function canonicalPair(source: string, target: string): [string, string] {
	return source <= target ? [source, target] : [target, source];
}

interface VisibleParallelEdgeRecord extends ParallelEdgeRecord {
	runtimeIds: string[];
	visible: boolean;
}

interface ParallelEdgeRecord {
	id: string;
	relation: string;
	directed: boolean;
	source: string;
	target: string;
}

function compareParallelEdges(
	left: ParallelEdgeRecord,
	right: ParallelEdgeRecord,
): number {
	return (
		left.relation.localeCompare(right.relation, undefined, {
			sensitivity: 'base',
		}) ||
		Number(left.directed) - Number(right.directed) ||
		left.source.localeCompare(right.source, undefined, {
			sensitivity: 'base',
		}) ||
		left.target.localeCompare(right.target, undefined, {
			sensitivity: 'base',
		}) ||
		left.id.localeCompare(right.id, undefined, { sensitivity: 'base' })
	);
}
