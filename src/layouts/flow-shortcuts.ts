import type { ConnectionFieldSpec } from '@/core/types';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';

interface LogicalEdge {
	source: string;
	target: string;
	group: string;
}

interface Vertex {
	children: Map<Vertex, string[]>;
	indegree: number;
	rank: number;
}

/** Display-only transitive reduction. Never mutate layout or visibility. */
export function getFlowShortcutEdges(
	graph: RuntimeGraph,
	specs: readonly ConnectionFieldSpec[] = [],
): ReadonlySet<string> {
	// A shortest-path trace can itself use a direct edge. Keep the full
	// graph while tracing and restore the display filter when tracing ends.
	if (graph.getAttribute('traceActive')) return new Set();
	const bidirectional = new Set(
		specs
			.filter((spec) => spec.mode === 'bidirectional')
			.map((spec) => spec.field.trim().toLowerCase()),
	);
	const edges = new Map<string, LogicalEdge>();
	const blocked = new Set<string>();
	graph.forEachEdge((key, a, from, to, start, end, undirected) => {
		const id = a.logicalEdgeId ?? key;
		if (blocked.has(id)) return;
		const source = a.logicalSource ?? from;
		const target = a.logicalTarget ?? to;
		const relation = a.relation.trim().toLowerCase();
		const field = a.sourceField?.trim().toLowerCase() || relation;
		if (
			undirected ||
			source === target ||
			a.hidden ||
			(a.opacity ?? 1) <= 0 ||
			(start.opacity ?? 1) <= 0 ||
			(end.opacity ?? 1) <= 0 ||
			a.styleHidden ||
			a.mergedInto != null ||
			a.mergedReverse != null ||
			a.semantic === false ||
			(a.kind && a.kind !== 'relation') ||
			!relation ||
			relation === 'link' ||
			relation === 'related' ||
			field === 'related' ||
			bidirectional.has(field) ||
			bidirectional.has(relation) ||
			start.hidden ||
			end.hidden ||
			!graph.hasNode(source) ||
			!graph.hasNode(target) ||
			graph.getNodeAttribute(source, 'hidden') ||
			graph.getNodeAttribute(target, 'hidden') ||
			graph.getNodeAttribute(source, 'isBend') ||
			graph.getNodeAttribute(target, 'isBend')
		) {
			// A partially hidden route cannot prove an alternative path.
			edges.delete(id);
			blocked.add(id);
			return;
		}
		edges.set(id, {
			source,
			target,
			group: JSON.stringify([relation, field]),
		});
	});

	const groups = new Map<string, Map<string, Vertex>>();
	for (const [id, { source, target, group }] of edges) {
		let vertices = groups.get(group);
		if (!vertices) {
			vertices = new Map();
			groups.set(group, vertices);
		}
		const from = vertex(vertices, source);
		const to = vertex(vertices, target);
		const parallel = from.children.get(to);
		if (parallel) parallel.push(id);
		else {
			from.children.set(to, [id]);
			to.indegree++;
		}
	}

	const shortcuts = new Set<string>();
	for (const vertices of groups.values()) reduceDag(vertices, shortcuts);
	return new Set([...shortcuts].sort());
}

function vertex(vertices: Map<string, Vertex>, id: string): Vertex {
	let value = vertices.get(id);
	if (!value) {
		value = { children: new Map(), indegree: 0, rank: 0 };
		vertices.set(id, value);
	}
	return value;
}

function reduceDag(
	vertices: Map<string, Vertex>,
	shortcuts: Set<string>,
): void {
	const order = [...vertices.values()].filter((v) => !v.indegree);
	for (const parent of order) {
		for (const child of parent.children.keys()) {
			if (--child.indegree === 0) order.push(child);
		}
	}
	// Simultaneous removal in a cycle could invalidate the paths we relied on.
	if (order.length !== vertices.size) return;
	order.forEach((v, index) => {
		v.rank = index;
	});

	// Traverse only as far as the last direct child. Starting one step
	// beyond each child excludes parallel one-hop edges as witnesses.
	for (const { children } of order) {
		if (children.size < 2) continue;
		let limit = 0;
		for (const child of children.keys())
			limit = Math.max(limit, child.rank);
		const reached = new Set<Vertex>();
		const pending = [...children.keys()];
		while (pending.length) {
			const current = pending.pop()!;
			if (current.rank >= limit) continue;
			for (const next of current.children.keys()) {
				if (next.rank > limit || reached.has(next)) continue;
				reached.add(next);
				if (!children.has(next)) pending.push(next);
			}
		}
		for (const [child, ids] of children) {
			if (reached.has(child)) for (const id of ids) shortcuts.add(id);
		}
	}
}
