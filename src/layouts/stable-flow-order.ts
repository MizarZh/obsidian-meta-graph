import type { FlowRelationRule } from '@/core/types';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';

export interface FlowLayerNode {
	id: string;
	layer: number;
	/** A preferred row, independent of previous positions or collision offsets. */
	ideal: number;
	order: number;
}

interface Vertex {
	id: string;
	before: Set<Vertex>;
	after: Set<Vertex>;
	component?: Component;
}

interface Component {
	nodes: Vertex[];
	parents: Set<Component>;
	layer: number;
	ideal: number;
	order: number;
}

/** A flow is a partial order. Explicit chart rules override field conventions.
 * Only placement changes direction. The stored relationship and its arrow do not. */
export function orderStableFlow(
	graph: RuntimeGraph,
	rules: readonly FlowRelationRule[],
	anchor: (id: string) => number,
	spreadBranches = false,
): { nodes: FlowLayerNode[]; conflictCount: number } {
	const placements = new Map(
		rules.map((rule) => [rule.field.trim().toLowerCase(), rule.placement]),
	);
	const vertices = new Map<string, Vertex>();
	for (const id of graph.nodes().sort()) {
		if (graph.getNodeAttribute(id, 'isBend')) continue;
		vertices.set(id, { id, before: new Set(), after: new Set() });
	}
	function connect(a: Vertex, b: Vertex) {
		a.after.add(b);
		b.before.add(a);
	}
	const constraints: [Vertex, Vertex][] = [];
	graph.forEachEdge((_id, edge, source, target, _a, _b, undirected) => {
		const a = vertices.get(source);
		const b = vertices.get(target);
		if (!a || !b) return;
		const field = (edge.sourceField ?? edge.relation).trim().toLowerCase();
		const placement = placements.get(field) ?? 'default';
		if (placement === 'parallel') {
			connect(a, b);
			connect(b, a);
			return;
		}
		let first = a;
		let last = b;
		if (
			placement !== 'default' ||
			field === 'prerequisite' ||
			field === 'prerequisites'
		) {
			const current = edge.sourcePath === target ? b : a;
			const linked = current === a ? b : a;
			first = placement === 'after' ? current : linked;
			last = placement === 'after' ? linked : current;
		} else if (
			undirected ||
			field === 'up' ||
			field === 'related' ||
			field === 'next'
		) {
			return;
		}
		connect(first, last);
		constraints.push([first, last]);
	});
	const components = collapseCycles(vertices);
	let conflictCount = 0;
	for (const [first, last] of constraints) {
		const a = first.component!,
			b = last.component!;
		if (a === b) conflictCount++;
		else b.parents.add(a);
	}

	// Kosaraju emits source components first. Use the longest prerequisite
	// path for depth. No layer depends on where a previous layer made space.
	const layers: Component[][] = [];
	for (const c of components) {
		for (const parent of c.parents)
			c.layer = Math.max(c.layer, parent.layer + 1);
		(layers[c.layer] ??= []).push(c);
	}
	if (
		spreadBranches &&
		layers.length > 2 &&
		layers.some(
			(layer) =>
				layer.filter((c) => c.nodes.some((n) => graph.degree(n.id) > 0))
					.length > 3,
		)
	) {
		shortenBranches(components, vertices, graph);
		// At least one longest path remains fixed, so every layer stays occupied.
		for (const layer of layers) layer.length = 0;
		for (const c of components) layers[c.layer]!.push(c);
	}
	const result: FlowLayerNode[] = [];
	for (const layer of layers) {
		for (const c of layer) {
			if (!c.parents.size) {
				c.ideal = anchor(c.nodes[0]!.id);
				continue;
			}
			// Fixed summation order even if Graphology enumerates the links differently.
			const parents = [...c.parents].sort(
				(a, b) => a.layer - b.layer || a.order - b.order,
			);
			let total = 0;
			const previous: number[] = [];
			for (const parent of parents) {
				const adjacent = parent.layer === c.layer - 1;
				if (adjacent) previous.push(parent.order);
				const weight = adjacent ? 3 : 1;
				c.ideal += parent.ideal * weight;
				total += weight;
			}
			c.ideal /= total;
			// The ordinal is only a tie-breaker. Inserting an unrelated sibling
			// preserves the relative order of all old parents (including medians).
			c.order = previous[(previous.length - 1) >> 1] ?? parents[0]!.order;
		}
		layer.sort(
			(a, b) =>
				a.ideal - b.ideal ||
				a.order - b.order ||
				(a.nodes[0]!.id < b.nodes[0]!.id ? -1 : a === b ? 0 : 1),
		);
		for (const [index, c] of layer.entries()) {
			c.order = index;
			for (const node of c.nodes)
				result.push({
					id: node.id,
					layer: c.layer,
					ideal: c.ideal,
					order: index,
				});
		}
	}
	return { nodes: result, conflictCount };
}

/** Move short branches toward their first use. Moving a component
 * cannot increase the total span of distinct precedence edges. Synchronous
 * passes bound how far a change can propagate back up a chain. */
function shortenBranches(
	components: Component[],
	vertices: Map<string, Vertex>,
	graph: RuntimeGraph,
) {
	const children = new Map<Component, Set<Component>>();
	for (const c of components) {
		for (const parent of c.parents) {
			let set = children.get(parent);
			if (!set) children.set(parent, (set = new Set()));
			set.add(c);
		}
	}
	const moves = new Map<Component, number>();
	for (let pass = 0; pass < 5; pass++) {
		for (const [c, targets] of children) {
			if (targets.size < c.parents.size) continue;
			let limit = Infinity;
			for (const t of targets) limit = Math.min(limit, t.layer - 1);
			if (limit > c.layer) moves.set(c, limit);
		}
		if (!moves.size) break;
		for (const [c, layer] of moves) c.layer = layer;
		moves.clear();
	}
	// Notes without a precedence constraint follow nearby anchored notes.
	// Never give an ordinary link a mandatory direction.
	for (const c of components) {
		if (c.parents.size || children.has(c)) continue;
		const ranks: number[] = [];
		for (const node of c.nodes) {
			for (const id of graph.neighbors(node.id)) {
				const other = vertices.get(id)?.component;
				if (other && (other.parents.size || children.has(other)))
					ranks.push(other.layer);
			}
		}
		if (ranks.length) {
			ranks.sort((a, b) => a - b);
			c.layer = ranks[(ranks.length - 1) >> 1]!;
		}
	}
}

/** Iterative passes keep deep chains and large cycles off the JS call stack. */
function collapseCycles(vertices: Map<string, Vertex>): Component[] {
	const seen = new Set<Vertex>();
	const finished: Vertex[] = [];
	for (const vertex of vertices.values()) {
		if (seen.has(vertex)) continue;
		const stack = [{ vertex, children: vertex.after.values() }];
		seen.add(vertex);
		while (stack.length) {
			const frame = stack[stack.length - 1]!;
			const child = frame.children.next();
			if (child.done) {
				finished.push(frame.vertex);
				stack.pop();
			} else if (!seen.has(child.value)) {
				seen.add(child.value);
				stack.push({
					vertex: child.value,
					children: child.value.after.values(),
				});
			}
		}
	}
	const components: Component[] = [];
	for (const vertex of finished.reverse()) {
		if (vertex.component) continue;
		const component: Component = {
			nodes: [],
			parents: new Set(),
			layer: 0,
			ideal: 0,
			order: 0,
		};
		components.push(component);
		const stack = [vertex];
		vertex.component = component;
		while (stack.length) {
			for (const prev of stack.pop()!.before) {
				if (prev.component) continue;
				prev.component = component;
				stack.push(prev);
			}
		}
	}
	// vertices already have canonical ID order, including within cycles.
	for (const vertex of vertices.values())
		vertex.component!.nodes.push(vertex);
	return components;
}
