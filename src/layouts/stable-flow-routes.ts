import type {
	GraphPosition,
	RuntimeGraph,
} from '@/graph/model/graphology-adapter';
import { sampleElkSpline } from '@/layouts/elk-spline';
import type { FlowCell, StableFlowGrid } from '@/layouts/stable-flow-grid';

interface Link {
	id: string;
	from: FlowCell;
	to: FlowCell;
	reverse: boolean;
	exit: number;
	entry: number;
	channel: number;
}

interface Track {
	link: Link;
	end: 'exit' | 'entry' | 'channel';
}

function pushTrack(tracks: Map<number, Track[]>, index: number, track: Track) {
	const group = tracks.get(index);
	if (group) group.push(track);
	else tracks.set(index, [track]);
}

function separateTracks(
	tracks: Map<number, Track[]>,
	center: (index: number) => number,
	gap: number,
) {
	for (const [index, items] of tracks) {
		// Allocate the whole gap in one pass. The edge ID order is the
		// last tie-breaker when multiple relationships share both endpoints.
		items.sort((a, b) => {
			if (a.end === 'channel')
				return (
					a.link.from.cross - b.link.from.cross ||
					a.link.to.cross - b.link.to.cross
				);
			const x = a.end === 'entry' ? a.link.channel : a.link.from.cross;
			const y =
				a.end === 'exit' && a.link.to.layer - a.link.from.layer > 1
					? a.link.channel
					: a.link.to.cross;
			const u = b.end === 'entry' ? b.link.channel : b.link.from.cross;
			const v =
				b.end === 'exit' && b.link.to.layer - b.link.from.layer > 1
					? b.link.channel
					: b.link.to.cross;
			const direction = Math.sign(x - y);
			return (
				direction - Math.sign(u - v) ||
				direction * (x - u) ||
				direction * (y - v)
			);
		});
		for (const [i, { link, end }] of items.entries()) {
			const t = items.length === 1 ? 0 : i / (items.length - 1) - 0.5;
			link[end] = center(index) + t * gap * 0.72;
		}
	}
}

/** Route long edges in a free strip between rows. A multi-slot text frame
 * can cover an intermediate strip, so skip those strips in both directions. */
function rowChannels(grid: StableFlowGrid) {
	const blocked = new Set<number>();
	for (const cell of grid.cells.values()) {
		const first = Math.round(cell.cross / grid.step - (cell.span - 1) / 2);
		for (let i = 0; i < cell.span - 1; i++) blocked.add(first + i);
	}
	const resolved = new Map<number, number>();
	return (row: number) => {
		const cached = resolved.get(row);
		if (cached !== undefined) return cached;
		let distance = 0;
		while (blocked.has(row - distance) && blocked.has(row + distance))
			distance++;
		const channel = blocked.has(row - distance)
			? row + distance
			: row - distance;
		resolved.set(row, channel);
		return channel;
	};
}

interface Crossing {
	left: number;
	right: number;
}

/** Pick a clear horizontal lane before allocating individual bends. At each
 * boundary two paths cross exactly when their order swaps. A difference array
 * scores a whole interval of candidate lanes per previously routed segment.
 * Short edges have no choice and are placed first. */
function assignChannels(
	links: Link[],
	grid: StableFlowGrid,
	freeRow: (row: number) => number,
) {
	const rows = new Map<number, Track[]>();
	const cuts = new Map<number, Crossing[]>();
	const { step } = grid;
	// Bound solver work and memory even for a dense or very deep DAG. Once
	// exhausted, the middle free row always remains a valid deterministic route.
	let budget = 250_000;
	const span = (l: Link) => l.to.layer - l.from.layer;
	const scores = new Int32Array(65);
	for (const link of [...links].sort((a, b) => span(a) - span(b))) {
		const { from, to } = link;
		if (from.layer === to.layer) continue;
		const first = from.layer,
			last = to.layer - 1;
		const a = from.cross / step,
			b = to.cross / step;
		const mid = (a + b) / 2;
		const low = Math.max(
			Math.floor(Math.min(a, b)) - 2,
			Math.floor(mid) - 32,
		);
		const high = Math.min(
			Math.floor(Math.max(a, b)) + 1,
			Math.floor(mid) + 31,
		);
		let best = freeRow(Math.floor(mid));
		const size = high - low + 1;
		if (first !== last) {
			let work = last - first + 1;
			for (let c = first; c <= last && work <= budget; c++)
				work += cuts.get(c)?.length ?? 0;
			if (work > budget) {
				budget = 0;
				pushTrack(rows, best, { link, end: 'channel' });
				continue;
			}
			budget -= work;
			scores.fill(0, 0, size + 1);
			for (let c = first; c <= last; c++) {
				const cross = cuts.get(c);
				if (!cross) continue;
				for (const { left, right } of cross) {
					let start = Math.min(left, right),
						end = Math.max(left, right);
					if (c === first) {
						if (a === left) continue;
						start = a < left ? right : -Infinity;
						end = a < left ? Infinity : right;
					} else if (c === last) {
						if (b === right) continue;
						start = b < right ? left : -Infinity;
						end = b < right ? Infinity : left;
					}
					const lo = Math.max(0, Math.floor(start + 0.5) - low);
					const hi = Math.min(size, Math.ceil(end - 0.5) - low);
					if (lo < hi) {
						scores[lo] = scores[lo]! + 1;
						scores[hi] = scores[hi]! - 1;
					}
				}
			}
			let price = Infinity,
				crossings = 0;
			for (let row = low; row <= high; row++) {
				crossings += scores[row - low]!;
				if (freeRow(row) !== row) continue;
				const y = row + 0.5;
				const cost =
					crossings +
					0.5 * (Math.abs(a - y) + Math.abs(b - y)) +
					0.05 * Math.abs(mid - y);
				if (cost < price) {
					best = row;
					price = cost;
				}
			}
			pushTrack(rows, best, { link, end: 'channel' });
		}
		for (let c = first; c <= last; c++) {
			let slice = cuts.get(c);
			if (!slice) cuts.set(c, (slice = []));
			slice.push({
				left: c === first ? a : best + 0.5,
				right: c === last ? b : best + 0.5,
			});
		}
	}
	return rows;
}

export function routeStableFlow(
	graph: RuntimeGraph,
	grid: StableFlowGrid,
	spline: boolean,
) {
	const routes = new Map<string, GraphPosition[]>();
	const links: Link[] = [];
	const columns = new Map<number, Track[]>();
	for (const id of graph.edges().sort()) {
		const a = grid.cells.get(graph.source(id)),
			b = grid.cells.get(graph.target(id));
		if (!a || !b) continue;
		const reverse = a.layer > b.layer;
		const from = reverse ? b : a,
			to = reverse ? a : b;
		const link = { id, from, to, reverse, exit: 0, entry: 0, channel: 0 };
		links.push(link);
		pushTrack(columns, from.layer, { link, end: 'exit' });
		if (to.layer - from.layer > 1) {
			pushTrack(columns, to.layer - 1, { link, end: 'entry' });
		}
	}
	const { point, step } = grid;
	const rows = assignChannels(links, grid, rowChannels(grid));
	separateTracks(rows, (i) => (i + 0.5) * step, grid.laneGap);
	separateTracks(columns, (i) => grid.gutters[i]!, grid.layerGap);
	// Two unrelated links can share the same row on opposite sides of a
	// gutter. Reserve the last strip for a short jog on the incoming side
	// rather than making them look like one continuous connection.
	const outbound = new Map<number, Map<number, number>>();
	for (const { from, to, exit } of links) {
		if (to.layer === from.layer + 1 && to.cross === from.cross) continue;
		let reach = outbound.get(from.layer);
		if (!reach)
			outbound.set(from.layer, (reach = new Map<number, number>()));
		reach.set(
			from.cross,
			Math.max(exit, reach.get(from.cross) ?? -Infinity),
		);
		if (to.layer === from.layer)
			reach.set(
				to.cross,
				Math.max(exit, reach.get(to.cross) ?? -Infinity),
			);
	}
	for (const { id, from: a, to: b, exit, entry, channel, reverse } of links) {
		const start = point(a.primary, a.cross),
			end = point(b.primary, b.cross);
		const vertices = [start, point(exit, a.cross)];
		if (a === b) {
			const y = a.cross + (a.span * step - grid.laneGap * 0.5) / 2;
			vertices.push(point(exit, y), point(a.primary, y));
		} else {
			const long = b.layer - a.layer > 1;
			if (long)
				vertices.push(point(exit, channel), point(entry, channel));
			const turn = long ? entry : exit;
			const reach = outbound.get(b.layer - 1)?.get(b.cross);
			if (
				b.layer > a.layer &&
				(long || a.cross !== b.cross) &&
				reach !== undefined &&
				turn < reach
			) {
				const join = grid.gutters[b.layer - 1]! + grid.layerGap * 0.44;
				const lane =
					b.cross +
					Math.sign((long ? channel : a.cross) - b.cross) *
						Math.min(12, step * 0.2);
				vertices.push(
					point(turn, lane),
					point(join, lane),
					point(join, b.cross),
				);
			} else if (long || a.cross !== b.cross)
				vertices.push(point(turn, b.cross));
		}
		vertices.push(end);
		if (reverse) vertices.reverse();
		routes.set(id, spline ? smoothPath(vertices) : vertices);
	}
	return routes;
}

// Preserve the end tangents and transit corridors of the orthogonal skeleton.
// Opposite controls at each corner form a continuous cubic chain.
function smoothPath(points: GraphPosition[]): GraphPosition[] {
	if (points.length <= 3) return points;
	if (
		points.length === 4 &&
		points[0]!.x !== points[3]!.x &&
		points[0]!.y !== points[3]!.y
	)
		return sampleElkSpline(points);
	const controls = [points[0]!];
	for (let i = 1; i < points.length - 1; i++) {
		const previous = points[i - 1]!,
			current = points[i]!,
			next = points[i + 1]!;
		const enter = {
			x: (previous.x + current.x) / 2,
			y: (previous.y + current.y) / 2,
		};
		const leave = {
			x: (next.x + current.x) / 2,
			y: (next.y + current.y) / 2,
		};
		if (i === 1) controls.push(previous, enter, enter);
		controls.push(current, current, leave);
	}
	const end = points.at(-1)!;
	controls.push(end, end, end);
	return sampleElkSpline(controls);
}
