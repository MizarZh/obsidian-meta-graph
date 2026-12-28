import type {
	ParallelCanvasRoute,
	ViewportPoint,
} from '@/graph/renderers/sigma/sigma-route-geometry';

/** Screen-space quadratic lanes. Sample for hits and labels, paint the exact Bézier. */
export function createParallelCurveRoute(
	source: ViewportPoint,
	target: ViewportPoint,
	sourceRadius: number,
	targetRadius: number,
	curveOffset: number,
): ParallelCanvasRoute | undefined {
	const dx = target.x - source.x;
	const dy = target.y - source.y;
	const length = Math.hypot(dx, dy);
	if (
		!Number.isFinite(length) ||
		length < 0.001 ||
		length <= sourceRadius + targetRadius
	)
		return undefined;
	// Match G6's Quadratic: clip the chord to both circles first, then
	// displace the control point along the counterclockwise screen normal.
	const ux = dx / length,
		uy = dy / length;
	const start = {
		x: source.x + ux * sourceRadius,
		y: source.y + uy * sourceRadius,
	};
	const end = {
		x: target.x - ux * targetRadius,
		y: target.y - uy * targetRadius,
	};
	const control = {
		x: (start.x + end.x) / 2 + uy * curveOffset,
		y: (start.y + end.y) / 2 - ux * curveOffset,
	};
	const tangentLength = Math.hypot(end.x - control.x, end.y - control.y);
	const endDirection = {
		x: (end.x - control.x) / tangentLength,
		y: (end.y - control.y) / tangentLength,
	};
	// Bound tessellation work; error scales with curvature rather than length.
	const segments = Math.min(
		64,
		Math.max(8, 2 * Math.ceil(Math.sqrt(Math.abs(curveOffset)))),
	);
	let left = Infinity,
		top = Infinity,
		right = -Infinity,
		bottom = -Infinity;
	const points = Array.from({ length: segments + 1 }, (_, i) => {
		const t = i / segments,
			u = 1 - t;
		const x = u * u * start.x + 2 * u * t * control.x + t * t * end.x;
		const y = u * u * start.y + 2 * u * t * control.y + t * t * end.y;
		left = Math.min(left, x);
		right = Math.max(right, x);
		top = Math.min(top, y);
		bottom = Math.max(bottom, y);
		return { x, y };
	});
	return {
		points,
		control,
		arrowDirection: endDirection,
		bounds: { left, right, top, bottom },
	};
}
