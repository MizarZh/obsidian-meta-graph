import { hashString } from '@/core/hash';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import type { FlowLayerNode } from '@/layouts/stable-flow-order';

/** Diffuse a deterministic scalar along links. Two steps also bring notes
 * with shared neighbors together, without materializing pairs at hubs.
 * Depth and edge direction stay entirely under the order solver's control. */
export function alignFlowNeighbors(
	graph: RuntimeGraph,
	nodes: FlowLayerNode[],
): boolean {
	const widths: number[] = [];
	let peak = 0;
	for (const { layer, id } of nodes) {
		if (!graph.degree(id)) continue;
		widths[layer] = (widths[layer] ?? 0) + 1;
		peak = Math.max(peak, widths[layer]);
	}
	// Narrow chains need no extra lanes. Keep their exact compact placement.
	if (peak <= 3 || !graph.size) return false;
	const names = nodes.map(({ id }) => id.slice(id.lastIndexOf('/') + 1));
	const compare = (i: number, j: number) =>
		names[i]! < names[j]! ? -1 : names[i]! > names[j]! ? 1 : i - j;
	const index = new Map(nodes.map(({ id }, i) => [id, i]));
	const links = nodes.map(() => new Set<number>());
	graph.forEachEdge((_key, _edge, a, b) => {
		const i = index.get(a),
			j = index.get(b);
		if (i === undefined || j === undefined || i === j) return;
		links[i]!.add(j);
		links[j]!.add(i);
	});
	const connected = links.filter((set) => set.size).length;
	if (!connected) return false;
	// A new root should not rescale every other layer. Keep isolated notes
	// outside the connected range and independent of the diffusion.
	const radius = Math.min(peak, 1.6 * Math.sqrt(connected));
	// A leaf follows its neighbor without dragging an established branch along.
	const neighbors = links.map((set) => {
		const ordered = [...set].sort(compare);
		const core = ordered.filter((j) => links[j]!.size > 1);
		return core.length ? core : ordered;
	});
	const weights = neighbors.map(
		(list) => 1 / Math.sqrt(Math.max(1, list.length)),
	);
	// Links supported by common neighbors carry more local information.
	// Bound intersection work per edge even for dense hubs.
	const support = neighbors.map((list, i) =>
		list.map((j) => {
			const a = links[i]!,
				b = links[j]!;
			const small = a.size < b.size ? a : b,
				large = a.size < b.size ? b : a;
			let count = 0;
			if (small.size <= 64)
				for (const k of small) if (large.has(k)) count++;
			return weights[j]! * (1 + count);
		}),
	);
	let values = Float64Array.from(names, (name) => 2 * hashString(name) - 1);
	let next = new Float64Array(nodes.length);
	for (let pass = 0; pass < 16; pass++) {
		for (const [i, list] of neighbors.entries()) {
			let sum = 0,
				total = 0;
			for (const [k, j] of list.entries()) {
				sum += values[j]! * support[i]![k]!;
				total += support[i]![k]!;
			}
			next[i] = total ? 0.38 * values[i]! + (0.62 * sum) / total : 0;
		}
		[values, next] = [next, values];
	}
	for (const [i, node] of nodes.entries()) {
		node.ideal = links[i]!.size
			? radius * Math.tanh(6 * values[i]!)
			: -Infinity;
	}
	nodes.sort(
		(a, b) =>
			a.layer - b.layer ||
			a.ideal - b.ideal ||
			compare(index.get(a.id)!, index.get(b.id)!),
	);
	return true;
}
