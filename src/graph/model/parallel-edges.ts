import type {
	RuntimeGraph,
	RuntimeEdgeAttributes,
} from '@/graph/model/graphology-adapter';

/**
 * During projection each edge is still a single segment, and hidden endpoints
 * have already been folded into its visibility. Record the common singleton
 * lane inline. Only pairs with multiple visible edges need sorting or merging.
 */
export class InitialParallelEdgeLanes {
	private readonly first = new Map<string, ParallelEdgeRecord>();
	private readonly groups = new Map<string, VisibleParallelEdgeRecord[]>();

	add(edge: ParallelEdgeRecord, attributes: RuntimeEdgeAttributes): void {
		const [source, target] = canonicalPair(edge.source, edge.target);
		const key = `${source}\u0000${target}`;
		attributes.parallelGroupKey = key;
		attributes.parallelLane = 0;
		attributes.parallelCount = 1;
		attributes.parallelDirection = edge.source === source ? 1 : -1;
		if (attributes.hidden) return;
		const first = this.first.get(key);
		if (!first) {
			this.first.set(key, edge);
			return;
		}
		let group = this.groups.get(key);
		if (!group) {
			group = [asDirectRecord(first)];
			this.groups.set(key, group);
		}
		group.push(asDirectRecord(edge));
	}

	apply(graph: RuntimeGraph): void {
		if (this.groups.size)
			applyGroups(graph, this.groups, laneWriter(graph));
	}
}

function asDirectRecord(edge: ParallelEdgeRecord): VisibleParallelEdgeRecord {
	return {
		id: edge.id,
		source: edge.source,
		target: edge.target,
		relation: edge.relation,
		directed: edge.directed,
		runtimeIds: [edge.id],
		visible: true,
	};
}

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
	const update = laneWriter(graph, changed);
	for (const edge of logicalEdges.values()) {
		const [source, target] = canonicalPair(edge.source, edge.target);
		const key = `${source}\u0000${target}`;
		const visible =
			edge.visible &&
			!graph.getNodeAttribute(edge.source, 'hidden') &&
			!graph.getNodeAttribute(edge.target, 'hidden');
		if (!visible) {
			update(
				edge.runtimeIds,
				key,
				0,
				1,
				edge.source <= edge.target ? 1 : -1,
			);
			continue;
		}
		const group = groups.get(key) ?? [];
		group.push(edge);
		groups.set(key, group);
	}
	applyGroups(graph, groups, update);
	return changed;
}

type LaneWriter = (
	ids: string[],
	key: string,
	lane: number,
	count: number,
	direction: 1 | -1,
	mergedReverse?: string,
	mergedInto?: string,
) => void;

function applyGroups(
	graph: RuntimeGraph,
	groups: Map<string, VisibleParallelEdgeRecord[]>,
	update: LaneWriter,
) {
	const merge = graph.getAttribute('mergeReciprocalEdges');
	for (const [key, group] of groups) {
		if (group.length > 1) group.sort(compareParallelEdges);
		const pairs =
			merge && group.length > 1
				? reciprocalPairs(graph, group)
				: undefined;
		const count = group.length - (pairs?.size ?? 0);
		const folded = pairs?.size ? new Set(pairs.values()) : undefined;
		let index = 0;
		for (const edge of group) {
			if (folded?.has(edge)) continue;
			const reverse = pairs?.get(edge);
			const lane = index++ - (count - 1) / 2;
			update(
				edge.runtimeIds,
				key,
				lane,
				count,
				edge.source <= edge.target ? 1 : -1,
				reverse?.id,
			);
			if (reverse)
				update(
					reverse.runtimeIds,
					key,
					lane,
					count,
					reverse.source <= reverse.target ? 1 : -1,
					undefined,
					edge.id,
				);
		}
	}
}

function laneWriter(graph: RuntimeGraph, changed?: string[]): LaneWriter {
	return function update(
		ids: string[],
		key: string,
		lane: number,
		count: number,
		direction: 1 | -1,
		mergedReverse?: string,
		mergedInto?: string,
	) {
		for (const id of ids) {
			const attributes = graph.getEdgeAttributes(id);
			if (
				attributes.parallelGroupKey === key &&
				attributes.parallelLane === lane &&
				attributes.parallelCount === count &&
				attributes.mergedReverse === mergedReverse &&
				attributes.mergedInto === mergedInto &&
				attributes.parallelDirection === direction
			)
				continue;
			// Batch publication is owned by the renderer refresh, not per-edge events.
			Object.assign(attributes, {
				parallelGroupKey: key,
				parallelLane: lane,
				parallelCount: count,
				parallelDirection: direction,
				mergedReverse,
				mergedInto,
			});
			changed?.push(id);
		}
	};
}

// Match only unambiguous semantic inverses. Never hide distinct paint or labels.
function reciprocalPairs(
	graph: RuntimeGraph,
	group: VisibleParallelEdgeRecord[],
) {
	const pairs = new Map<
		VisibleParallelEdgeRecord,
		VisibleParallelEdgeRecord
	>();
	// There is normally one directed record per relation and endpoint pair.
	// Leave ambiguous duplicates separate rather than choosing an arbitrary ID.
	const byDirection = new Map<string, VisibleParallelEdgeRecord | null>();
	for (const edge of group) {
		if (
			!edge.directed ||
			edge.source === edge.target ||
			edge.runtimeIds.length !== 1 ||
			edge.runtimeIds[0] !== edge.id ||
			graph.getEdgeAttribute(edge.id, 'semantic') === false
		)
			continue;
		const key = (edge.source < edge.target ? '+' : '-') + edge.relation;
		byDirection.set(key, byDirection.has(key) ? null : edge);
	}
	for (const [primary, secondary] of [
		['+related', '-related'],
		['+next', '-prerequisite'],
		['-next', '+prerequisite'],
	] as const) {
		const edge = byDirection.get(primary);
		const reverse = byDirection.get(secondary);
		if (!edge || !reverse) continue;
		const a = graph.getEdgeAttributes(edge.id),
			b = graph.getEdgeAttributes(reverse.id);
		if (
			a.color === b.color &&
			a.size === b.size &&
			a.opacity === b.opacity &&
			a.arrowSize === b.arrowSize &&
			a.arrowStyle === b.arrowStyle &&
			a.lineStyle === b.lineStyle &&
			a.label === b.label &&
			a.type === b.type &&
			!a.logicalEdgeId &&
			!b.logicalEdgeId
		)
			pairs.set(edge, reverse);
	}
	return pairs;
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

/** G6 quadratic control offset, measured in the renderer's geometry units. */
export function parallelCurveOffset(
	attributes: ParallelEdgeRouteAttributes,
	scale: number,
): number {
	return getCanonicalParallelLane(attributes) * 30 * scale;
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

// eslint-disable-next-line @typescript-eslint/unbound-method -- Intl.Collator exposes compare as a bound function through its getter.
const compareText = new Intl.Collator(undefined, { sensitivity: 'base' })
	.compare;

function compareParallelEdges(
	left: ParallelEdgeRecord,
	right: ParallelEdgeRecord,
): number {
	return (
		compareText(left.relation, right.relation) ||
		Number(left.directed) - Number(right.directed) ||
		compareText(left.source, right.source) ||
		compareText(left.target, right.target) ||
		compareText(left.id, right.id)
	);
}
