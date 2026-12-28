import type {
	GraphPosition,
	RuntimeGraph,
} from '@/graph/model/graphology-adapter';
import { branchCorridors } from '@/layouts/stable-flow-corridors';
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

function trackRange({ link, end }: Track) {
	const { from, to, channel } = link;
	if (end === 'channel') return [from.layer, to.layer - 1] as const;
	const a = end === 'entry' ? channel : from.cross;
	const b = end === 'exit' && to.layer - from.layer > 1 ? channel : to.cross;
	return [Math.min(a, b), Math.max(a, b)] as const;
}

// Only overlapping runs need separate tracks. Count the longest chain of
// preceding overlaps in both directions. The normalized rank preserves each
// constraint while letting disjoint runs reuse the full width of the gap.
function overlapRanks(
	ranges: readonly (readonly [number, number])[],
	reverse: boolean,
) {
	const n = ranges.length;
	const ranks = new Uint16Array(n);
	const step = reverse ? -1 : 1;
	const start = reverse ? n - 1 : 0;
	for (let i = start; i >= 0 && i < n; i += step) {
		const range = ranges[i]!;
		let rank = 0;
		for (let j = start; j !== i; j += step) {
			if (ranks[j]! < rank) continue;
			const previous = ranges[j]!;
			if (range[0] <= previous[1] && previous[0] <= range[1])
				rank = ranks[j]! + 1;
		}
		ranks[i] = rank;
	}
	return ranks;
}

// When another edge joins an occupied row from above, place it above
// the through tracks. Mirror that rule below and at the far end.
function channelOrder(a: Link, b: Link, y: number) {
	const start = Math.sign(a.from.cross - y);
	const end = Math.sign(a.to.cross - y);
	return (
		start - Math.sign(b.from.cross - y) ||
		start * (a.from.layer - b.from.layer) ||
		a.from.cross - b.from.cross ||
		end - Math.sign(b.to.cross - y) ||
		end * (b.to.layer - a.to.layer) ||
		a.to.cross - b.to.cross
	);
}

function separateTracks(
	tracks: Map<number, Track[]>,
	center: (index: number) => number,
	gap: number,
) {
	for (const [index, items] of tracks) {
		// Allocate the whole gap in one pass. The edge ID order is the
		// last tie-breaker when multiple relationships share both endpoints.
		const middle = center(index);
		items.sort((a, b) => {
			if (a.end === 'channel')
				return channelOrder(a.link, b.link, middle);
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
		// Fall back to the sorted order in very busy gutters, keeping
		// pairwise work bounded by a constant per track.
		const ranges = items.length <= 256 ? items.map(trackRange) : null;
		const before = ranges && overlapRanks(ranges, false),
			after = ranges && overlapRanks(ranges, true);
		for (const [i, { link, end }] of items.entries()) {
			const l = before?.[i] ?? i,
				r = after?.[i] ?? items.length - 1 - i;
			const t = l + r === 0 ? 0 : l / (l + r) - 0.5;
			link[end] = middle + t * gap * 0.8;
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

// Isolate the hot loop so the runtime can optimize it during the first layout,
// independently of channel selection and the refinement budget.
function scoreCut(
	cross: Link[],
	link: Link,
	c: number,
	step: number,
	offset: number,
	low: number,
	size: number,
	scores: Float64Array,
) {
	const first = link.from.layer;
	const last = link.to.layer - 1;
	const a = link.from.cross / step;
	const b = link.to.cross / step;
	for (const other of cross) {
		if (other === link) continue;
		const left =
			c === other.from.layer
				? other.from.cross / step
				: other.channel + offset;
		const right =
			c === other.to.layer - 1
				? other.to.cross / step
				: other.channel + offset;
		// A shared corridor costs a fraction of a crossing per occupied
		// cut. Prefer free lanes without making large detours for them.
		const at = other.channel - low;
		if (other.to.layer - other.from.layer > 1 && at >= 0 && at < size) {
			scores[at] = scores[at]! + 0.125;
			scores[at + 1] = scores[at + 1]! - 0.125;
		}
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
		const lo = Math.max(0, Math.floor(start + (1 - offset)) - low);
		const hi = Math.min(size, Math.ceil(end - offset) - low);
		if (lo < hi) {
			scores[lo] = scores[lo]! + 1;
			scores[hi] = scores[hi]! - 1;
		}
	}
}

/** Pick a clear horizontal lane before allocating individual bends. At each
 * boundary two paths cross exactly when their order swaps. A difference array
 * scores a whole interval of candidate lanes per previously routed segment.
 * Short edges have no choice and are placed first. */
function assignChannels(
	links: Link[],
	step: number,
	offset: number,
	freeRow: (row: number) => number,
	branches: ReturnType<typeof branchCorridors> | undefined,
) {
	const rows = new Map<number, Track[]>();
	const cuts = new Map<number, Link[]>();
	const scale = branches ? 2 : 1;
	// Bound solver work and memory even for a dense or very deep DAG. Once
	// exhausted, the middle free row always remains a valid deterministic route.
	let budget = 250_000;
	const span = (l: Link) => l.to.layer - l.from.layer;
	const scores = new Float64Array(65);
	const ordered = [...links].sort((a, b) => span(a) - span(b));
	// During scoring, channel is the row index. separateTracks replaces
	// it with the final coordinate only after both passes are complete.
	// Revisit edges with through segments once all local turns are known.
	for (const refine of [false, true]) {
		for (const link of ordered) {
			const { from, to } = link;
			if (span(link) < (refine ? 3 : 1)) continue;
			const first = from.layer,
				last = to.layer - 1;
			const a = from.cross / step,
				b = to.cross / step;
			const mid = (a + b) / 2;
			const low = Math.max(
				Math.floor(Math.min(a, b)) - 2 * scale,
				Math.floor(mid) - 32,
			);
			const high = Math.min(
				Math.floor(Math.max(a, b)) + (branches ? 4 : 1),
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
					if (refine) break;
					link.channel = best;
					continue;
				}
				budget -= work;
				scores.fill(0, 0, size + 1);
				for (let c = first; c <= last; c++) {
					const cross = cuts.get(c);
					if (!cross) continue;
					scoreCut(cross, link, c, step, offset, low, size, scores);
				}
				const lanes = branches?.between(from, to);

				let price = Infinity,
					crossings = 0;
				for (let row = low; row <= high; row++) {
					crossings += scores[row - low]!;
					if (lanes ? lanes.blocked(row) : freeRow(row) !== row)
						continue;
					const y = row + offset;
					const cost =
						crossings +
						(lanes?.penalty(row) ?? 0) +
						(0.5 * (Math.abs(a - y) + Math.abs(b - y)) +
							0.05 * Math.abs(mid - y)) /
							scale;
					if (cost < price) {
						best = row;
						price = cost;
					}
				}
				if (lanes && price === Infinity)
					best = lanes.free(Math.round(mid));
				link.channel = best;
			}
			if (refine) continue;
			for (let c = first; c <= last; c++) {
				let slice = cuts.get(c);
				if (!slice) cuts.set(c, (slice = []));
				slice.push(link);
			}
		}
		if (budget <= 0) break;
	}
	for (const link of ordered)
		if (span(link) > 1)
			pushTrack(rows, link.channel, { link, end: 'channel' });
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
	const branches =
		links[0]?.from.branch !== undefined ? branchCorridors(grid) : undefined;
	const unit = branches ? step / 2 : step;
	const offset = branches ? 0 : 0.5;
	const rows = assignChannels(
		links,
		unit,
		offset,
		branches?.fallback.free ?? rowChannels(grid),
		branches,
	);
	separateTracks(
		rows,
		(i) => (i + offset) * unit,
		branches ? Math.min(grid.laneGap, unit) : grid.laneGap,
	);
	// A branch-spanning segment can run past many other notes. Keep the
	// turns in the middle of the gutter so these runs clear both ranks.
	separateTracks(
		columns,
		(i) => grid.gutters[i]!,
		branches ? grid.layerGap / 2 : grid.layerGap,
	);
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
		if (!spline) routes.set(id, vertices);
		else if (branches && a.branch !== b.branch)
			routes.set(
				id,
				roundBranchTurns(vertices, Math.min(step, grid.layerGap) / 2),
			);
		else routes.set(id, smoothPath(vertices));
	}
	return routes;
}

// A cubic spanning an entire branch gap can cut across several notes.
// Round just the corners with tangent quadratic arcs, keeping the middle
// of each long run on the allocated track. Bound sampling work per turn.
function roundBranchTurns(points: GraphPosition[], radius: number) {
	const result = [points[0]!];
	let previous = points[0]!;
	for (let i = 1; i < points.length - 1; i++) {
		const corner = points[i]!,
			next = points[i + 1]!;
		const ax = previous.x - corner.x,
			ay = previous.y - corner.y;
		const bx = next.x - corner.x,
			by = next.y - corner.y;
		if ((!ax && !ay) || (!bx && !by)) continue;
		previous = corner;
		if (ax * by === ay * bx) continue;
		const enter = Math.min(0.5, radius / Math.abs(ax || ay));
		const leave = Math.min(0.5, radius / Math.abs(bx || by));
		for (let j = 0; j <= 8; j++) {
			const t = j / 8,
				a = (1 - t) ** 2 * enter,
				b = t * t * leave;
			const x = corner.x + a * ax + b * bx,
				y = corner.y + a * ay + b * by;
			const last = result.at(-1)!;
			if (x !== last.x || y !== last.y) result.push({ x, y });
		}
	}
	result.push(points.at(-1)!);
	return result;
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
