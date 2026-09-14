import type { ElkPoint } from 'elkjs/lib/elk.bundled.js';

/** ELK SPLINES sections encode cubic Bezier chains, including repeated controls. */
export function sampleElkSpline(controls: readonly ElkPoint[]): ElkPoint[] {
	if (controls.length < 3) return controls.map((point) => ({ ...point }));
	// Compound-edge joins can leave a trailing partial span. Repeat the final
	// endpoint to complete it, preserving the endpoint and avoiding a control
	// polygon fallback. Never deduplicate controls before decoding.
	const chain = [...controls];
	while ((chain.length - 1) % 3 !== 0) chain.push(chain.at(-1)!);
	const points: ElkPoint[] = [{ ...controls[0]! }];
	for (let i = 0; i + 3 < chain.length; i += 3) {
		flatten(
			chain[i]!,
			chain[i + 1]!,
			chain[i + 2]!,
			chain[i + 3]!,
			0,
			points,
		);
	}
	return points;
}

function midpoint(a: ElkPoint, b: ElkPoint): ElkPoint {
	return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function flatten(
	a: ElkPoint,
	b: ElkPoint,
	c: ElkPoint,
	d: ElkPoint,
	depth: number,
	points: ElkPoint[],
): void {
	// Geometric distance to the chord, independent of Bezier parameter speed.
	// Repeated controls on a straight span must not generate dozens of nodes.
	// Segment distance (not distance to an infinite line) retains overshoots.
	const error = Math.max(distanceToChord(b, a, d), distanceToChord(c, a, d));
	if (error <= 0.25 || depth >= 10) {
		appendPoint(points, d);
		return;
	}
	const ab = midpoint(a, b),
		bc = midpoint(b, c),
		cd = midpoint(c, d);
	const abc = midpoint(ab, bc),
		bcd = midpoint(bc, cd),
		center = midpoint(abc, bcd);
	flatten(a, ab, abc, center, depth + 1, points);
	flatten(center, bcd, cd, d, depth + 1, points);
}

function distanceToChord(
	point: ElkPoint,
	start: ElkPoint,
	end: ElkPoint,
): number {
	const dx = end.x - start.x,
		dy = end.y - start.y;
	const lengthSquared = dx * dx + dy * dy;
	const t =
		lengthSquared > 0
			? Math.max(
					0,
					Math.min(
						1,
						((point.x - start.x) * dx + (point.y - start.y) * dy) /
							lengthSquared,
					),
				)
			: 0;
	return Math.hypot(point.x - start.x - t * dx, point.y - start.y - t * dy);
}

/** Remove only redundant straight joins, without simplifying curved spans. */
function appendPoint(points: ElkPoint[], point: ElkPoint): void {
	const last = points.at(-1)!;
	if (Math.hypot(last.x - point.x, last.y - point.y) < 1e-9) return;
	const previous = points.at(-2);
	if (previous && distanceToChord(last, previous, point) < 1e-9) points.pop();
	points.push({ ...point });
}
