import type { PlanarEdgeRoute } from '@/layouts/planar-geometry';

// Work in CSS pixels with u along the flow, v across it. A tight pair of
// crossings should still look like a continuous wire, not a dashed one.
const APERTURE = 1.8;
const END_GUARD = 4;
const BUCKET = 48;
const MAX_COMPARISONS = 100_000;
const MAX_BINS = 65_536;
const EPSILON = 0.01;

interface Span {
	line: PlanarEdgeRoute;
	lo: number;
	hi: number;
	at: number;
	half: number;
}

export interface FlowGap {
	u: number;
	v: number;
	over: number;
	under: number;
}

function unrelated(a: PlanarEdgeRoute, b: PlanarEdgeRoute): boolean {
	return (
		a.source !== b.source &&
		a.target !== b.target &&
		a.source !== b.target &&
		a.target !== b.source
	);
}

function lowerBound(spans: readonly Span[], lower: number) {
	let l = 0;
	let r = spans.length;
	while (l < r) {
		const m = (l + r) >>> 1;
		if (spans[m]!.at < lower) l = m + 1;
		else r = m;
	}
	return l;
}

/** Screen-space intersections only. Include short runs as obstacles so a
 * gap can never turn a nearby bend or a bundle junction into a broken wire. */
export class FlowCrossings {
	private readonly over: Span[] = [];
	private readonly under: Span[] = [];
	private readonly length: number;
	private readonly breadth: number;

	constructor(
		private readonly vertical: boolean,
		width: number,
		height: number,
	) {
		this.length = vertical ? height : width;
		this.breadth = vertical ? width : height;
	}

	add(
		line: PlanarEdgeRoute,
		x: number,
		y: number,
		x2: number,
		y2: number,
		width: number,
	) {
		if (!Number.isFinite(x + y + x2 + y2 + width) || width <= 0) return;
		const u = this.vertical ? y : x,
			v = this.vertical ? x : y;
		const u2 = this.vertical ? y2 : x2,
			v2 = this.vertical ? x2 : y2;
		const half = Math.max(0.5, width / 2);
		if (Math.abs(v2 - v) < EPSILON) {
			const lo = Math.min(u, u2),
				hi = Math.max(u, u2);
			if (
				v < -END_GUARD ||
				v > this.breadth + END_GUARD ||
				hi < 0 ||
				lo > this.length ||
				hi - lo < EPSILON
			)
				return;
			this.over.push({ line, lo, hi, at: v, half });
		} else if (Math.abs(u2 - u) < EPSILON) {
			const lo = Math.min(v, v2),
				hi = Math.max(v, v2);
			if (
				u < 0 ||
				u > this.length ||
				hi < 0 ||
				lo > this.breadth ||
				hi - lo <= 2 * END_GUARD ||
				half > 4
			)
				return;
			this.under.push({ line, lo, hi, at: u, half });
		}
	}

	finish(): FlowGap[] {
		const gaps: FlowGap[] = [];
		if (!this.over.length || !this.under.length) return gaps;
		// Sort once, then each narrow column can be queried in vertical order.
		const bins: Span[][] = [];
		let budget = MAX_BINS;
		this.over.sort((a, b) => a.at - b.at);
		for (const s of this.over) {
			const last = Math.floor(
				Math.min(this.length, s.hi + END_GUARD) / BUCKET,
			);
			for (
				let i = Math.max(0, Math.floor((s.lo - END_GUARD) / BUCKET));
				i <= last;
				i++
			) {
				if (--budget < 0) return gaps;
				(bins[i] ??= []).push(s);
			}
		}
		budget = MAX_COMPARISONS;
		for (const s of this.under) {
			const runs = bins[Math.floor(s.at / BUCKET)];
			if (!runs) continue;
			let previous = -Infinity;
			let pending: FlowGap | undefined;
			const end = Math.min(s.hi, this.breadth + END_GUARD);
			for (
				let i = lowerBound(runs, Math.max(s.lo, -END_GUARD));
				i < runs.length;
				i++
			) {
				if (--budget < 0) return gaps;
				const h = runs[i]!;
				if (h.at > end) break;
				if (h.lo > s.at + s.half + 1 || h.hi < s.at - s.half - 1)
					continue;
				const room = Math.min(
					h.at - s.lo,
					s.hi - h.at,
					s.at - h.lo,
					h.hi - s.at,
				);
				const safe =
					room > END_GUARD + Math.max(h.half, s.half) &&
					unrelated(h.line, s.line) &&
					h.half <= 4;
				// Several links can legitimately share a trunk. Count the
				// crossing once and leave enough ink for its widest stroke.
				if (h.at - previous < EPSILON) {
					if (!safe) pending = undefined;
					else if (pending)
						pending.over = Math.max(pending.over, h.half);
					continue;
				}
				const clear =
					h.at - previous >
					END_GUARD + h.half + (pending?.over ?? 0.5);
				if (clear && pending) gaps.push(pending);
				pending =
					clear && safe
						? { u: s.at, v: h.at, over: h.half, under: s.half }
						: undefined;
				previous = h.at;
			}
			if (pending) gaps.push(pending);
		}
		return gaps;
	}
}

/** Mask only the shoulders of the underpass. The continuous stroke, its
 * color and both original picking paths are left intact. */
export function paintFlowGaps(
	ctx: CanvasRenderingContext2D,
	gaps: readonly FlowGap[],
	vertical: boolean,
	background: string,
): void {
	if (!gaps.length) return;
	ctx.save();
	ctx.fillStyle = background;
	ctx.beginPath();
	for (const g of gaps) {
		const left = g.u - g.under - 0.8,
			width = 2 * (g.under + 0.8);
		const near = g.v - g.over - APERTURE,
			far = g.v + g.over;
		if (vertical) {
			ctx.rect(near, left, APERTURE, width);
			ctx.rect(far, left, APERTURE, width);
		} else {
			ctx.rect(left, near, width, APERTURE);
			ctx.rect(left, far, width, APERTURE);
		}
	}
	ctx.fill();
	ctx.restore();
}
