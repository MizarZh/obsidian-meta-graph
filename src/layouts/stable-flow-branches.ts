import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import type { FlowCell } from '@/layouts/stable-flow-grid';

interface Branch {
	id: number;
	cells: FlowCell[];
	volume: number;
	neighbors: Map<Branch, number>;
	gain: number;
	partner?: Branch;
}

function add(a: Branch, b: Branch, weight: number) {
	a.neighbors.set(b, (a.neighbors.get(b) ?? 0) + weight);
}

function merge(a: Branch, b: Branch) {
	a.volume += b.volume;
	for (const cell of b.cells) a.cells.push(cell);
	b.cells.length = 0;
	a.neighbors.delete(b);
	b.neighbors.delete(a);
	for (const [other, weight] of b.neighbors) {
		other.neighbors.delete(b);
		add(a, other, weight);
		add(other, a, weight);
	}
	b.neighbors.clear();
}

// Greedy modularity on the undirected multigraph. A parallel link contributes
// one more vote. Never use folders or palette rules as community boundaries.
function communities(graph: RuntimeGraph, cells: Map<string, FlowCell>) {
	const branches = [...cells.keys()].sort().map<Branch>((name, id) => ({
		id,
		cells: [cells.get(name)!],
		volume: 0,
		neighbors: new Map(),
		gain: -1,
	}));
	const byNode = new Map(branches.map((b) => [b.cells[0]!.id, b]));
	let total = 0;
	graph.forEachEdge((_id, _edge, source, target) => {
		const a = byNode.get(source),
			b = byNode.get(target);
		if (!a || !b || a === b) return;
		add(a, b, 1);
		add(b, a, 1);
		a.volume++;
		b.volume++;
		total += 2;
	});
	const isolated = branches.filter((b) => !b.volume).map((b) => b.cells[0]!);
	let active = branches.filter((b) => b.volume);
	// Exact single merges on ordinary flows. Once the scan budget is spent,
	// batch disjoint positive-gain merges to avoid quadratic scans on large graphs.
	let budget = 500000;
	// Cache each row's winning higher-id neighbor. Charge the original
	// undirected scan cost even on cache hits to keep the batch boundary fixed.
	while (budget > 0) {
		let best: Branch | undefined;
		for (const a of active) {
			if (!a.cells.length) continue;
			budget -= a.neighbors.size / 2;
			if (a.gain < 0) {
				a.gain = 0;
				a.neighbors.forEach((weight, b) => {
					if (a.id >= b.id) return;
					const gain = total * weight - a.volume * b.volume;
					if (gain > 0 && gain >= a.gain) {
						if (gain === a.gain && b.id < a.partner!.id) return;
						a.partner = b;
						a.gain = gain;
					}
				});
			}
			// Active rows are in ascending id order. Later rows win ties.
			if (a.gain > 0 && (!best || a.gain >= best.gain)) best = a;
		}
		if (!best) break;
		merge(best, best.partner!);
		best.gain = -1;
		for (const neighbor of best.neighbors.keys()) neighbor.gain = -1;
	}
	active = active.filter((b) => b.cells.length);
	while (budget <= 0 && active.length > 1) {
		const pairs: { a: Branch; b: Branch; gain: number }[] = [];
		for (const a of active) {
			for (const [b, w] of a.neighbors) {
				if (a.id >= b.id) continue;
				const gain = total * w - a.volume * b.volume;
				if (gain > 0) pairs.push({ a, b, gain });
			}
		}
		pairs.sort(
			(x, y) => y.gain - x.gain || y.a.id - x.a.id || y.b.id - x.b.id,
		);
		const used = new Set<Branch>();
		for (const { a, b } of pairs) {
			if (used.has(a) || used.has(b)) continue;
			merge(a, b);
			used.add(a);
			used.add(b);
		}
		if (used.size < active.length / 16) break;
		active = active.filter((b) => b.cells.length);
	}
	return { active: active.filter((b) => b.cells.length), isolated };
}

function median(b: Branch) {
	const xs = b.cells.map((c) => c.cross).sort((a, b) => a - b);
	return (xs[xs.length >> 1]! + xs[(xs.length - 1) >> 1]!) / 2;
}

// Merge the two most strongly connected runs. Try both orientations of
// each run and keep the one with the shortest weighted inter-branch spans.
function orderBranches(branches: Branch[]) {
	const centers = new Map(branches.map((b) => [b, median(b)]));
	branches.sort((a, b) => centers.get(a)! - centers.get(b)! || a.id - b.id);
	if (branches.length > 48) return branches;
	const paths = branches.map((b) => [b]);
	const weight = (a: Branch, b: Branch) => a.neighbors.get(b) ?? 0;
	function cost(path: Branch[]) {
		let distance = 0;
		for (let j = 1; j < path.length; j++)
			for (let i = 0; i < j; i++)
				distance += (j - i) * weight(path[i]!, path[j]!);
		return distance;
	}
	while (paths.length > 1) {
		let best = -1,
			left = 0,
			right = 1;
		for (let i = 0; i < paths.length; i++)
			for (let j = i + 1; j < paths.length; j++) {
				const a = paths[i]!,
					b = paths[j]!;
				let links = 0;
				for (const x of a) for (const y of b) links += weight(x, y);
				const score = links / (a.length * b.length);
				if (score >= best) {
					best = score;
					left = i;
					right = j;
				}
			}
		const b = paths.splice(right, 1)[0]!,
			a = paths.splice(left, 1)[0]!;
		let shortest = Infinity,
			joined: Branch[] = [];
		for (const u of [a, a.slice().reverse()])
			for (const v of [b, b.slice().reverse()]) {
				const path = u.concat(v),
					distance = cost(path);
				if (distance < shortest) {
					shortest = distance;
					joined = path;
				}
			}
		paths.push(joined);
	}
	const result = paths[0]!;
	const drift = (seq: Branch[]) =>
		seq.reduce((sum, b, i) => sum + (branches.indexOf(b) - i) ** 2, 0);
	const reversed = result.slice().reverse();
	return drift(result) > drift(reversed) ? reversed : result;
}

export function packFlowBranches(
	graph: RuntimeGraph,
	cells: Map<string, FlowCell>,
	step: number,
) {
	const { active, isolated } = communities(graph, cells);
	if (active.length < 2) return false;
	const blocks = orderBranches(active).map((b) => b.cells);
	if (isolated.length) blocks.push(isolated);
	const right = new Map<number, number>();
	for (const [branch, members] of blocks.entries()) {
		const rows = new Map<number, FlowCell[]>();
		for (const cell of members) {
			cell.branch = branch;
			const row = rows.get(cell.layer);
			if (row) row.push(cell);
			else rows.set(cell.layer, [cell]);
		}
		let center = -Infinity;
		const halfWidths = new Map<number, number>();
		for (const [layer, row] of rows) {
			const half = (row.reduce((n, c) => n + c.span, 0) - 1) / 2;
			halfWidths.set(layer, half);
			center = Math.max(center, (right.get(layer) ?? -1) + half + 2.5);
		}
		for (const [layer, row] of rows) {
			row.sort((a, b) => a.cross - b.cross);
			let lane = center - halfWidths.get(layer)!;
			for (const cell of row) {
				cell.cross = (lane + (cell.span - 1) / 2) * step;
				lane += cell.span;
			}
			right.set(layer, lane - 1);
		}
	}
	return true;
}
