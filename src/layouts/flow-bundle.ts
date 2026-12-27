import type { FlowDirection } from '@/core/types';
import type {
	GraphPosition as Point,
	RuntimeGraph,
} from '@/graph/model/graphology-adapter';
import type { FlowNodeFootprint } from '@/layouts/flow-node-footprints';

interface Box {
	id: string;
	p: number;
	c: number;
	half: number;
	side: number;
}

interface Link {
	id: string;
	from: Box;
	to: Box;
	style: string;
}

interface Fan {
	key: string;
	incoming: boolean;
	anchor: Box;
	sign: number;
	links: Link[];
}

interface Span {
	link: Link;
	low: number;
	high: number;
}

// Route in primary/cross coordinates. Every candidate has two turns in
// endpoint gutters and a straight trunk, even when leaves span several layers.
const clearance = 6;
const separation = 12;
const maxDetour = 120;

// Subtracting and re-adding a port offset can move a track by a few ULPs.
// Quantize reservations only. Preserve the actual route coordinates.
function trackKey(position: number) {
	return Math.round(position * 1000);
}

function fans(links: Link[]): Fan[] {
	const groups = new Map<string, Fan>();
	for (const link of links) {
		const direction = Math.sign(link.to.p - link.from.p);
		if (!direction) continue;
		for (const incoming of [false, true]) {
			const anchor = incoming ? link.to : link.from;
			const sign = incoming ? -direction : direction;
			const key = JSON.stringify([incoming, anchor.id, sign, link.style]);
			const group = groups.get(key) ?? {
				key,
				incoming,
				anchor,
				sign,
				links: [] as Link[],
			};
			group.links.push(link);
			groups.set(key, group);
		}
	}
	return [...groups.values()]
		.filter((group) => group.links.length >= 2)
		.sort(
			(a, b) =>
				b.links.length - a.links.length || (a.key < b.key ? -1 : 1),
		);
}

/** A reserved collinear span is different from an ordinary crossing.
 * Keep the base reservations too, so a rejected fan cannot leave a later
 * fan on top of its unchanged route. */
function channels() {
	const along = new Map<number, Span[]>();
	const across = new Map<number, Span[]>();
	// Index each run by the cells it touches. A perpendicular query sees
	// a run exactly once, in the one cell containing their intersection.
	type Run = Span & { fixed: number };
	type Column = Map<number, Run[]>;
	const tracks = [new Map<number, Column>(), new Map<number, Column>()];
	const strip = (position: number) => Math.floor(position / 128);
	let work = 0,
		entries = 0;
	function count(
		link: Link,
		a: Point,
		b: Point,
		replaced?: ReadonlyMap<Link, Point[]>,
	) {
		const h = a.y === b.y;
		const fixed = h ? a.y : a.x;
		const lo = Math.min(h ? a.x : a.y, h ? b.x : b.y);
		const hi = Math.max(h ? a.x : a.y, h ? b.x : b.y);
		if (lo === hi) return 0;
		const perpendicular = tracks[h ? 1 : 0]!.get(strip(fixed));
		if (!perpendicular) return 0;
		let result = 0;
		const start = strip(lo),
			end = strip(hi);
		if (
			!Number.isSafeInteger(start) ||
			!Number.isSafeInteger(end) ||
			end - start > 1024
		) {
			work = Infinity;
			return Infinity;
		}
		for (let i = start; i <= end; i++) {
			const list = perpendicular.get(i);
			if (!list) continue;
			work += list.length;
			for (const s of list) {
				if (
					lo < s.fixed &&
					s.fixed < hi &&
					s.low < fixed &&
					fixed < s.high &&
					(replaced
						? !replaced.has(s.link)
						: s.link.from !== link.from && s.link.to !== link.to)
				)
					result++;
			}
		}
		return result;
	}
	return {
		// Bound the optional bundling pass on dense graphs. Unprocessed
		// links retain the supplied orthogonal route.
		exhausted: (checks = 0) => (work += checks) > 25_000_000,
		crossings(
			link: Link,
			path: Point[],
			replaced?: ReadonlyMap<Link, Point[]>,
			limit = Infinity,
		) {
			let result = 0;
			let previous = { x: link.from.p, y: link.from.c };
			for (const point of path) {
				result += count(link, previous, point, replaced);
				if (result > limit) return result;
				previous = point;
			}
			return (
				result +
				count(link, previous, { x: link.to.p, y: link.to.c }, replaced)
			);
		},
		reserve(link: Link, a: Point, b: Point) {
			if (a.x !== b.x && a.y !== b.y) return;
			const horizontal = a.y === b.y;
			const index = horizontal ? along : across;
			const fixed = horizontal ? a.y : a.x;
			const u = horizontal ? a.x : a.y,
				v = horizontal ? b.x : b.y;
			if (u === v) return;
			const spans = index.get(trackKey(fixed)) ?? [];
			const span = {
				link,
				low: Math.min(u, v),
				high: Math.max(u, v),
				fixed,
			};
			spans.push(span);
			index.set(trackKey(fixed), spans);
			const track = tracks[horizontal ? 0 : 1]!;
			const key = strip(fixed);
			const start = strip(span.low),
				end = strip(span.high);
			entries += end - start + 1;
			if (
				!Number.isSafeInteger(start) ||
				!Number.isSafeInteger(end) ||
				end - start > 1024 ||
				entries > 200_000
			) {
				work = Infinity;
				return;
			}
			for (let i = start; i <= end; i++) {
				let column = track.get(i);
				if (!column) track.set(i, (column = new Map<number, Run[]>()));
				const cell = column.get(key);
				if (cell) cell.push(span);
				else column.set(key, [span]);
			}
		},
		clear(
			link: Link,
			horizontal: boolean,
			fixed: number,
			a: number,
			b: number,
			trunk = false,
		) {
			if (a === b) return true;
			const spans = (horizontal ? along : across).get(trackKey(fixed));
			if (!spans) return true;
			const low = Math.min(a, b),
				high = Math.max(a, b);
			return spans.every(
				(s) =>
					s.high <= low ||
					s.low >= high ||
					((!trunk || s.link.style === link.style) &&
						(s.link.from === link.from || s.link.to === link.to)),
			);
		},
	};
}

function intersects(box: Box, p: number, q: number, c: number, d: number) {
	return (
		box.p + box.half + clearance > Math.min(p, q) &&
		box.p - box.half - clearance < Math.max(p, q) &&
		box.c + box.side + clearance > Math.min(c, d) &&
		box.c - box.side - clearance < Math.max(c, d)
	);
}

function branch(
	link: Link,
	anchor: Box,
	leaf: Box,
	sign: number,
	lane: number,
	setback: number,
	boxes: Box[],
	occupied: ReturnType<typeof channels>,
): Point[] | undefined {
	const a = anchor.p + sign * (anchor.half + 8);
	const b = leaf.p - sign * setback;
	if ((b - a) * sign < separation) return;
	if (
		!occupied.clear(link, true, lane, a, b, true) ||
		!occupied.clear(link, false, b, lane, leaf.c) ||
		!occupied.clear(link, true, leaf.c, b, leaf.p)
	)
		return;
	if (occupied.exhausted(boxes.length)) return;
	for (const box of boxes) {
		if (
			intersects(box, anchor.p, a, anchor.c, anchor.c) ||
			intersects(box, a, a, anchor.c, lane) ||
			intersects(box, a, b, lane, lane) ||
			intersects(box, b, b, lane, leaf.c) ||
			intersects(box, b, leaf.p, leaf.c, leaf.c)
		)
			return;
	}
	// Keep the port and trunk endpoints distinct on a straight departure.
	const port = lane === anchor.c ? anchor.p + sign * anchor.half : a;
	return [
		{ x: port, y: anchor.c },
		{ x: a, y: lane },
		{ x: b, y: lane },
		{ x: b, y: leaf.c },
	];
}

function chooseFan(
	fan: Fan,
	links: Link[],
	boxes: Box[],
	occupied: ReturnType<typeof channels>,
	routes: Map<string, Point[]>,
) {
	const { anchor, incoming, sign } = fan;
	const leafOf = (edge: Link) => (incoming ? edge.from : edge.to);
	if (links.every((link) => leafOf(link) === leafOf(links[0]!)))
		return new Map<Link, Point[]>();
	// The anchor row gives the longest straight stem. Reuse nearby clear
	// lanes and the median existing turn before taking a longer detour.
	const lanes = new Set([anchor.c]);
	// Keep branches into the same layer aligned even when their labels
	// have different widths. The widest box sets the common turn.
	const widths = new Map<number, number>();
	const turns: number[] = [];
	for (const link of links) {
		const route = routes.get(link.id)!;
		const leaf = leafOf(link);
		widths.set(leaf.p, Math.max(leaf.half, widths.get(leaf.p) ?? 0));
		const turn = (incoming ? route : route.slice().reverse()).find(
			(p) => Math.abs(p.y - leaf.c) > 0.01,
		);
		if (turn) {
			const offset = (leaf.p - turn.x) * sign - leaf.half;
			if (offset >= 8) turns.push(offset);
		}
		for (let i = 1; i < route.length; i++) {
			const a = route[i - 1]!,
				b = route[i]!;
			if (a.y === b.y && Math.abs(a.x - b.x) >= separation)
				lanes.add(a.y);
		}
	}
	const gap = anchor.side + clearance + separation;
	for (const distance of [gap, gap + separation]) {
		lanes.add(anchor.c - distance);
		lanes.add(anchor.c + distance);
	}
	const candidates = [...lanes]
		.sort(
			(a, b) => Math.abs(a - anchor.c) - Math.abs(b - anchor.c) || a - b,
		)
		.slice(0, 9);
	// A detour adds at most 120 units to a path. Each candidate therefore
	// stays within 60 units of the cross-axis range between its two ends.
	const prior = new Map<Link, number>();
	const obstacles = new Map<Link, Box[]>();
	let obstacleCount = 0;
	for (const link of links) {
		if (occupied.exhausted(boxes.length)) return new Map<Link, Point[]>();
		prior.set(link, occupied.crossings(link, routes.get(link.id)!));
		const leaf = leafOf(link);
		const lo = Math.min(anchor.p, leaf.p),
			hi = Math.max(anchor.p, leaf.p);
		const low = Math.min(anchor.c, leaf.c) - maxDetour / 2,
			high = Math.max(anchor.c, leaf.c) + maxDetour / 2;
		const nearby = boxes.filter(
			(box) =>
				box !== anchor &&
				box !== leaf &&
				intersects(box, lo, hi, low, high),
		);
		obstacleCount += nearby.length;
		if (obstacleCount > 100_000) return new Map<Link, Point[]>();
		obstacles.set(link, nearby);
	}
	turns.sort((a, b) => a - b);
	const offsets = new Set([
		8,
		32,
		68,
		turns[Math.floor(turns.length / 2)] ?? 20,
	]);
	let best = new Map<Link, Point[]>();
	let bestCost = Infinity;
	// All offsets for a given lane share the anchor port, initial turn
	// and detour budget. Check these once and skip infeasible offsets.
	const port = anchor.p + sign * (anchor.half + 8);
	const possible = links.filter((link) =>
		occupied.clear(link, true, anchor.c, anchor.p, port),
	);
	for (const lane of candidates) {
		const candidatesAtLane: { link: Link; extra: number }[] = [];
		for (const link of possible) {
			const leaf = leafOf(link);
			const extra =
				Math.abs(anchor.c - lane) +
				Math.abs(leaf.c - lane) -
				Math.abs(anchor.c - leaf.c);
			if (
				extra <=
					Math.min(
						maxDetour,
						0.18 *
							(Math.abs(anchor.p - leaf.p) +
								Math.abs(anchor.c - leaf.c)),
					) &&
				occupied.clear(link, false, port, anchor.c, lane)
			)
				candidatesAtLane.push({ link, extra });
		}
		if (candidatesAtLane.length < 2 || candidatesAtLane.length < best.size)
			continue;
		for (const offset of offsets) {
			const selected = new Map<Link, Point[]>();
			const leaves = new Set<Box>();
			let cost = Math.abs(lane - anchor.c) + offset;
			for (const { link, extra } of candidatesAtLane) {
				if (occupied.exhausted()) return best;
				const leaf = leafOf(link);
				const path = branch(
					link,
					anchor,
					leaf,
					sign,
					lane,
					widths.get(leaf.p)! + offset,
					obstacles.get(link)!,
					occupied,
				);
				if (!path) continue;
				if (incoming) path.reverse();
				const allowance = prior.get(link)!;
				const delta =
					occupied.crossings(link, path, undefined, allowance) -
					allowance;
				if (delta > 0) continue;
				cost += extra + delta * 32;
				selected.set(link, path);
				leaves.add(leaf);
			}
			if (
				leaves.size >= 2 &&
				(selected.size > best.size ||
					(selected.size === best.size && cost < bestCost))
			) {
				// The fast per-link estimate ignores siblings. A rejected sibling
				// keeps its old route, so check the actual set before committing.
				let change = 0;
				for (const [edge, path] of selected) {
					if (occupied.exhausted()) return best;
					change +=
						occupied.crossings(edge, path, selected) -
						occupied.crossings(
							edge,
							routes.get(edge.id)!,
							selected,
						);
				}
				if (change <= 0) {
					best = selected;
					bestCost = cost;
				}
			}
			if (occupied.exhausted() || best.size === links.length) return best;
		}
	}
	return best;
}

export function bundleFlowRoutes(
	graph: RuntimeGraph,
	baseRoutes: ReadonlyMap<string, Point[]>,
	direction: FlowDirection,
	footprints: ReadonlyMap<string, FlowNodeFootprint> | undefined,
	fallback: (a: Point, b: Point, d: FlowDirection) => Point[],
): Map<string, Point[]> {
	const horizontal = direction === 'LR' || direction === 'RL';
	const orient = ({ x, y }: Point) =>
		horizontal ? { x, y } : { x: y, y: x };
	const nodes = new Map<string, Box>();
	graph.forEachNode((id, node) => {
		if (node.isBend) return;
		const fp = footprints?.get(id);
		const diameter = node.size * 2 + 8;
		const width = Math.max(
			fp?.width ?? 120,
			node.flowTextBox?.width ?? 0,
			diameter,
		);
		const height = Math.max(
			fp?.height ?? 44,
			node.flowTextBox?.height ?? 0,
			diameter,
		);
		const { x: p, y: c } = orient(node);
		nodes.set(id, {
			id,
			p,
			c,
			half: (horizontal ? width : height) / 2,
			side: (horizontal ? height : width) / 2,
		});
	});
	const boxes = [...nodes.values()];
	const links: Link[] = [];
	const routes = new Map<string, Point[]>();
	const occupied = channels();
	function reserve(link: Link, route: Point[]) {
		let previous = { x: link.from.p, y: link.from.c };
		for (const point of route) {
			occupied.reserve(link, previous, point);
			previous = point;
		}
		occupied.reserve(link, previous, { x: link.to.p, y: link.to.c });
	}
	// Hidden edges can reappear without a fresh solve.
	for (const id of graph.edges().sort()) {
		const a = graph.getEdgeAttributes(id);
		if (a.logicalEdgeId) continue;
		const from = nodes.get(graph.source(id)),
			to = nodes.get(graph.target(id));
		if (!from || !to) continue;
		const style = JSON.stringify([
			graph.isDirected(id),
			a.relation,
			a.sourceField,
			a.kind,
			a.semantic,
			a.lineStyle,
			a.color,
			a.size,
			a.arrowStyle,
			a.arrowSize,
		]);
		const link = { id, from, to, style };
		links.push(link);
		const route = (
			baseRoutes.get(id) ??
			fallback(
				graph.getNodeAttributes(from.id),
				graph.getNodeAttributes(to.id),
				direction,
			)
		).map(orient);
		routes.set(id, route);
		reserve(link, route);
	}
	const claimed = new Set<Link>();
	for (const fan of fans(links)) {
		if (occupied.exhausted()) break;
		const available = fan.links.filter((link) => !claimed.has(link));
		if (available.length < 2) continue;
		const chosen = chooseFan(fan, available, boxes, occupied, routes);
		for (const [link, path] of chosen) {
			claimed.add(link);
			reserve(link, path);
			routes.set(link.id, path);
		}
	}
	return new Map([...routes].map(([id, route]) => [id, route.map(orient)]));
}
