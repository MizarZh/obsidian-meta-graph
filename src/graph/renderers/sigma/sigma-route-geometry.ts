import type { FlowDirection } from '@/core/types';
import type { FlowRouteKind } from '@/graph/model/graphology-adapter';

const ENDPOINT_STUB_PX = 8;
export interface ViewportPoint {
	x: number;
	y: number;
}

export interface ParallelCanvasRoute {
	control?: ViewportPoint;
	points: readonly ViewportPoint[];
	arrowDirection: ViewportPoint;
	/** Optional arrow tip for native logical routes whose arrow is not at the end. */
	arrowTip?: ViewportPoint;
	bounds: { left: number; top: number; right: number; bottom: number };
}

export function createParallelCanvasRoute(
	source: ViewportPoint,
	target: ViewportPoint,
	sourceRadius: number,
	targetRadius: number,
	laneOffset: number,
	preferredAxis?: ViewportPoint,
): ParallelCanvasRoute | undefined {
	const direct = { x: target.x - source.x, y: target.y - source.y };
	const distance = Math.hypot(direct.x, direct.y);
	if (distance < 0.001) return undefined;
	let axis = normalize(preferredAxis ?? direct);
	if (axis.x * direct.x + axis.y * direct.y < 0) {
		axis = { x: -axis.x, y: -axis.y };
	}
	if (Math.abs(axis.x) > 0.001 && Math.abs(axis.y) > 0.001) {
		return createDirectParallelChordRoute(
			source,
			target,
			sourceRadius,
			targetRadius,
			laneOffset,
			axis,
		);
	}
	const bridge =
		axis.x !== 0
			? { x: (source.x + target.x) / 2, y: source.y }
			: { x: source.x, y: (source.y + target.y) / 2 };
	return createParallelCanvasRouteFromPolyline(
		[source, bridge, target],
		source,
		target,
		sourceRadius,
		targetRadius,
		laneOffset,
		axis,
	);
}

function createDirectParallelChordRoute(
	source: ViewportPoint,
	target: ViewportPoint,
	sourceRadius: number,
	targetRadius: number,
	laneOffset: number,
	axis: ViewportPoint,
): ParallelCanvasRoute {
	const normal = { x: -axis.y, y: axis.x };
	const distance = distanceBetweenViewport(source, target);
	const available = Math.max(0, distance - sourceRadius - targetRadius);
	const stub = Math.min(ENDPOINT_STUB_PX, Math.max(2, available / 4));
	const sourcePort = add(source, scale(axis, sourceRadius));
	const targetPort = add(target, scale(axis, -targetRadius));
	const sourceAxisStub = add(sourcePort, scale(axis, stub));
	const targetAxisStub = add(targetPort, scale(axis, -stub));
	const offset = scale(normal, laneOffset);
	const points = [
		sourcePort,
		sourceAxisStub,
		add(sourceAxisStub, offset),
		add(targetAxisStub, offset),
		targetAxisStub,
		targetPort,
	];
	return {
		points,
		arrowDirection: axis,
		bounds: boundsOf(points),
	};
}

/**
 * Creates a compact parallel route from an existing Flow polyline. The base
 * polyline is kept as the source of truth. Axis-aligned routes use offset
 * segment intersections; sampled smooth routes use local tangent offsets.
 */
export function createParallelCanvasRouteFromPolyline(
	basePoints: readonly ViewportPoint[],
	source: ViewportPoint,
	target: ViewportPoint,
	sourceRadius: number,
	targetRadius: number,
	laneOffset: number,
	preferredAxis?: ViewportPoint,
	routeKind: FlowRouteKind | boolean = 'orthogonal',
): ParallelCanvasRoute | undefined {
	const direct = { x: target.x - source.x, y: target.y - source.y };
	const distance = Math.hypot(direct.x, direct.y);
	if (distance < 0.001) return undefined;
	let axis = normalize(preferredAxis ?? direct);
	if (axis.x * direct.x + axis.y * direct.y < 0) {
		axis = { x: -axis.x, y: -axis.y };
	}
	const resolvedRouteKind: FlowRouteKind =
		typeof routeKind === 'boolean'
			? routeKind
				? 'rounded'
				: 'orthogonal'
			: routeKind;
	const smooth = resolvedRouteKind !== 'orthogonal';
	const base = smooth
		? deduplicateViewportPoints(basePoints)
		: normalizeViewportRoute(basePoints, axis);
	const normalized =
		resolvedRouteKind === 'curve' ? base : ensureEndpointAxis(base, axis);
	if (normalized.length < 2) return undefined;
	const shifted = smooth
		? offsetSmoothPolyline(
				normalized,
				laneOffset,
				resolvedRouteKind === 'curve',
			)
		: offsetOrthogonalPolyline(normalized, laneOffset);
	const points =
		resolvedRouteKind === 'curve'
			? clipCurveRouteEndpoints(
					shifted,
					source,
					target,
					sourceRadius,
					targetRadius,
				)
			: clipRouteEndpoints(
					shifted,
					source,
					target,
					sourceRadius,
					targetRadius,
					axis,
				);
	if (points.length < 2) return undefined;
	const last = points.at(-1)!;
	const previous = points.at(-2)!;
	return {
		points,
		arrowDirection:
			resolvedRouteKind === 'curve'
				? (normalizeVector({
						x: last.x - previous.x,
						y: last.y - previous.y,
					}) ?? axis)
				: axis,
		bounds: boundsOf(points),
	};
}

/** Trim the existing curve at node circles; never replace its interior. */
function clipCurveRouteEndpoints(
	points: readonly ViewportPoint[],
	source: ViewportPoint,
	target: ViewportPoint,
	sourceRadius: number,
	targetRadius: number,
): ViewportPoint[] {
	const fromSource = trimCurveAtCircle(points, source, sourceRadius);
	return trimCurveAtCircle(
		fromSource.reverse(),
		target,
		targetRadius,
	).reverse();
}

function trimCurveAtCircle(
	points: readonly ViewportPoint[],
	center: ViewportPoint,
	radius: number,
): ViewportPoint[] {
	if (radius <= 0) return points.map((point) => ({ ...point }));
	const outside = points.findIndex(
		(point) => distanceBetweenViewport(point, center) >= radius,
	);
	if (outside < 0) return [];
	if (outside === 0) return points.map((point) => ({ ...point }));
	const start = points[outside - 1]!;
	const end = points[outside]!;
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const sx = start.x - center.x;
	const sy = start.y - center.y;
	const a = dx * dx + dy * dy;
	const b = 2 * (sx * dx + sy * dy);
	const c = sx * sx + sy * sy - radius * radius;
	const t = Math.max(
		0,
		Math.min(1, (-b + Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a)),
	);
	return deduplicateViewportPoints([
		{ x: start.x + dx * t, y: start.y + dy * t },
		...points.slice(outside),
	]);
}

/**
 * Offsets a sampled smooth route without replacing its curve with new
 * orthogonal elbows. A local averaged tangent keeps the offset smooth
 * through each sampled corner while preserving the source geometry.
 */
function offsetSmoothPolyline(
	points: readonly ViewportPoint[],
	offset: number,
	taperEndpoints = false,
): ViewportPoint[] {
	const originalPoints = deduplicateViewportPoints(points);
	const sourcePoints =
		taperEndpoints && Math.abs(offset) >= 0.001
			? sampleCurveOffsetSpans(originalPoints)
			: originalPoints;
	if (sourcePoints.length < 2 || Math.abs(offset) < 0.001) {
		return sourcePoints.map((point) => ({ ...point }));
	}
	const distances = [0];
	for (let i = 1; i < sourcePoints.length; i++) {
		distances.push(
			distances[i - 1]! +
				distanceBetweenViewport(sourcePoints[i - 1]!, sourcePoints[i]!),
		);
	}
	const total = distances.at(-1)!;
	// Relative to the route, so zoom never changes the taper region.
	const taperLength = total / 3;
	return sourcePoints.map((point, index) => {
		const previous = sourcePoints[index - 1];
		const next = sourcePoints[index + 1];
		const incoming = previous
			? normalizeVector({
					x: point.x - previous.x,
					y: point.y - previous.y,
				})
			: undefined;
		const outgoing = next
			? normalizeVector({
					x: next.x - point.x,
					y: next.y - point.y,
				})
			: undefined;
		const tangent = averageDirection(incoming, outgoing);
		if (!tangent) return { ...point };
		const t =
			taperEndpoints && taperLength > 0
				? Math.min(
						1,
						distances[index]! / taperLength,
						(total - distances[index]!) / taperLength,
					)
				: 1;
		const localOffset = offset * t * t * (3 - 2 * t);
		return {
			x: point.x - tangent.y * localOffset,
			y: point.y + tangent.x * localOffset,
		};
	});
}

/**
 * Keep every layout vertex and add a bounded set of arc-length samples.
 * Sparse long spans otherwise interpolate between two near-zero endpoint
 * offsets and never reach the intended lane separation. Relative samples keep
 * the offset geometry independent of camera zoom.
 */
function sampleCurveOffsetSpans(
	points: readonly ViewportPoint[],
): ViewportPoint[] {
	if (points.length < 2) return [...points];
	const lengths = points
		.slice(1)
		.map((point, i) => distanceBetweenViewport(points[i]!, point));
	const total = lengths.reduce((sum, length) => sum + length, 0);
	if (total < 0.001) return [...points];
	const result: ViewportPoint[] = [points[0]!];
	let travelled = 0;
	let sample = 1;
	const count = 24;
	for (let i = 0; i < lengths.length; i++) {
		const length = lengths[i]!;
		const endDistance = travelled + length;
		while (sample < count && (total * sample) / count < endDistance) {
			const distance = (total * sample) / count;
			if (distance > travelled && length > 0) {
				result.push(
					interpolateViewport(
						points[i]!,
						points[i + 1]!,
						(distance - travelled) / length,
					),
				);
			}
			sample++;
		}
		result.push(points[i + 1]!);
		travelled = endDistance;
	}
	return deduplicateViewportPoints(result);
}

export function normalizeVector(
	vector: ViewportPoint,
): ViewportPoint | undefined {
	const length = Math.hypot(vector.x, vector.y);
	return length > 0.001
		? { x: vector.x / length, y: vector.y / length }
		: undefined;
}

function averageDirection(
	incoming: ViewportPoint | undefined,
	outgoing: ViewportPoint | undefined,
): ViewportPoint | undefined {
	if (!incoming) return outgoing;
	if (!outgoing) return incoming;
	const averaged = normalizeVector({
		x: incoming.x + outgoing.x,
		y: incoming.y + outgoing.y,
	});
	return averaged ?? outgoing;
}

function normalizeViewportRoute(
	points: readonly ViewportPoint[],
	axis: ViewportPoint,
): ViewportPoint[] {
	const sourcePoints = deduplicateViewportPoints(points);
	if (sourcePoints.length < 2) return sourcePoints;
	const horizontal = Math.abs(axis.x) >= Math.abs(axis.y);
	const normalized: ViewportPoint[] = [sourcePoints[0]!];
	for (let index = 1; index < sourcePoints.length; index += 1) {
		const current = sourcePoints[index]!;
		const previous = normalized.at(-1)!;
		if (isAxisAlignedViewport(previous, current)) {
			normalized.push(current);
			continue;
		}
		const isLast = index === sourcePoints.length - 1;
		const elbow = horizontal
			? isLast
				? { x: previous.x, y: current.y }
				: { x: current.x, y: previous.y }
			: isLast
				? { x: current.x, y: previous.y }
				: { x: previous.x, y: current.y };
		normalized.push(elbow, current);
	}
	return deduplicateViewportPoints(normalized);
}

function ensureEndpointAxis(
	points: readonly ViewportPoint[],
	axis: ViewportPoint,
): ViewportPoint[] {
	if (points.length < 2) return points.map((point) => ({ ...point }));
	const horizontal = Math.abs(axis.x) >= Math.abs(axis.y);
	const result = [...points];
	const first = result[0]!;
	const firstNext = result[1]!;
	if (
		horizontal
			? !isHorizontal(first, firstNext)
			: !isVertical(first, firstNext)
	) {
		const stub = Math.max(
			2,
			Math.min(
				ENDPOINT_STUB_PX,
				distanceBetweenViewport(first, firstNext) / 2,
			),
		);
		const firstStub = add(first, scale(axis, stub));
		const firstJoin = horizontal
			? { x: firstStub.x, y: firstNext.y }
			: { x: firstNext.x, y: firstStub.y };
		result.splice(1, 0, firstStub, firstJoin);
	}

	const lastIndex = result.length - 1;
	const last = result[lastIndex]!;
	const previous = result[lastIndex - 1]!;
	if (
		horizontal ? !isHorizontal(previous, last) : !isVertical(previous, last)
	) {
		const stub = Math.max(
			2,
			Math.min(
				ENDPOINT_STUB_PX,
				distanceBetweenViewport(previous, last) / 2,
			),
		);
		const lastStub = add(last, scale(axis, -stub));
		const lastJoin = horizontal
			? { x: lastStub.x, y: previous.y }
			: { x: previous.x, y: lastStub.y };
		result.splice(result.length - 1, 0, lastJoin, lastStub);
	}
	return deduplicateViewportPoints(result);
}

function offsetOrthogonalPolyline(
	points: readonly ViewportPoint[],
	offset: number,
): ViewportPoint[] {
	// ensureEndpointAxis already removed adjacent duplicates.
	const sourcePoints = points;
	if (sourcePoints.length < 2 || Math.abs(offset) < 0.001) {
		return [...sourcePoints];
	}
	const shifted: ViewportPoint[] = [];
	for (let index = 0; index < sourcePoints.length; index += 1) {
		const point = sourcePoints[index]!;
		if (index === 0) {
			shifted.push(
				shiftPointForSegment(point, sourcePoints[index + 1]!, offset),
			);
			continue;
		}
		if (index === sourcePoints.length - 1) {
			shifted.push(
				shiftPointForSegment(
					point,
					point,
					offset,
					sourcePoints[index - 1],
				),
			);
			continue;
		}
		const previous = sourcePoints[index - 1]!;
		const next = sourcePoints[index + 1]!;
		const incoming = shiftPointForSegment(point, point, offset, previous);
		const outgoing = shiftPointForSegment(point, next, offset);
		const incomingHorizontal = isHorizontal(previous, point);
		const outgoingHorizontal = isHorizontal(point, next);
		if (incomingHorizontal === outgoingHorizontal) {
			shifted.push(incoming);
		} else if (incomingHorizontal) {
			shifted.push({ x: outgoing.x, y: incoming.y });
		} else {
			shifted.push({ x: incoming.x, y: outgoing.y });
		}
	}
	return deduplicateViewportPoints(shifted);
}

function shiftPointForSegment(
	point: ViewportPoint,
	to: ViewportPoint,
	offset: number,
	from?: ViewportPoint,
): ViewportPoint {
	const start = from ?? point;
	const dx = to.x - start.x;
	const dy = to.y - start.y;
	if (Math.abs(dx) >= Math.abs(dy)) {
		return { x: point.x, y: point.y + offset * (Math.sign(dx) || 1) };
	}
	return { x: point.x - offset * (Math.sign(dy) || 1), y: point.y };
}

/**
 * Attaches an axis-aligned route to side-center node ports. Lane separation is
 * introduced only after a short outward stub, so the node boundary never
 * becomes a top/bottom port for horizontal Flow routes (or left/right for
 * vertical Flow routes).
 */
function clipRouteEndpoints(
	points: readonly ViewportPoint[],
	source: ViewportPoint,
	target: ViewportPoint,
	sourceRadius: number,
	targetRadius: number,
	axis: ViewportPoint,
): ViewportPoint[] {
	if (points.length < 2) return points.map((point) => ({ ...point }));
	const shifted = points;
	const lastIndex = shifted.length - 1;
	if (shifted.length === 2) {
		return deduplicateViewportPoints([
			createDirectionalPort(
				source,
				Math.max(0, sourceRadius),
				axis,
				true,
			),
			createDirectionalPort(
				target,
				Math.max(0, targetRadius),
				axis,
				false,
			),
		]);
	}
	const firstCorridor = shifted[1]!;
	const lastCorridor = shifted[lastIndex - 1]!;
	const sourcePort = createDirectionalPort(
		source,
		Math.max(0, sourceRadius),
		axis,
		true,
	);
	const targetPort = createDirectionalPort(
		target,
		Math.max(0, targetRadius),
		axis,
		false,
	);
	const available = Math.max(0, dotAlongAxis(targetPort, sourcePort, axis));
	const sourceReach = Math.max(
		0,
		dotAlongAxis(firstCorridor, sourcePort, axis),
	);
	const targetReach = Math.max(
		0,
		dotAlongAxis(targetPort, lastCorridor, axis),
	);
	const stub = Math.min(
		ENDPOINT_STUB_PX,
		available / 4,
		sourceReach / 2,
		targetReach / 2,
	);
	const sourceStub = add(sourcePort, scale(axis, stub));
	const targetStub = add(targetPort, scale(axis, -stub));
	const sourceFanout = connectDirectionalPort(
		sourceStub,
		firstCorridor,
		axis,
	);
	const targetFanout = connectDirectionalPort(targetStub, lastCorridor, axis);
	return deduplicateViewportPoints([
		sourcePort,
		sourceStub,
		sourceFanout,
		...shifted.slice(1, -1),
		targetFanout,
		targetStub,
		targetPort,
	]);
}

function createDirectionalPort(
	center: ViewportPoint,
	radius: number,
	axis: ViewportPoint,
	source: boolean,
): ViewportPoint {
	return {
		x: center.x + (source ? axis.x : -axis.x) * radius,
		y: center.y + (source ? axis.y : -axis.y) * radius,
	};
}

function connectDirectionalPort(
	port: ViewportPoint,
	corridor: ViewportPoint,
	axis: ViewportPoint,
): ViewportPoint {
	if (Math.abs(axis.x) >= Math.abs(axis.y)) {
		return { x: port.x, y: corridor.y };
	}
	return { x: corridor.x, y: port.y };
}

function dotAlongAxis(
	point: ViewportPoint,
	reference: ViewportPoint,
	axis: ViewportPoint,
): number {
	return (point.x - reference.x) * axis.x + (point.y - reference.y) * axis.y;
}

function isAxisAlignedViewport(
	left: ViewportPoint,
	right: ViewportPoint,
): boolean {
	return isHorizontal(left, right) || isVertical(left, right);
}

function isHorizontal(left: ViewportPoint, right: ViewportPoint): boolean {
	return Math.abs(left.y - right.y) < 0.001;
}

function isVertical(left: ViewportPoint, right: ViewportPoint): boolean {
	return Math.abs(left.x - right.x) < 0.001;
}

function deduplicateViewportPoints(
	points: readonly ViewportPoint[],
): ViewportPoint[] {
	const result: ViewportPoint[] = [];
	for (const point of points) {
		const previous = result.at(-1);
		if (
			previous &&
			Math.abs(previous.x - point.x) < 0.001 &&
			Math.abs(previous.y - point.y) < 0.001
		) {
			continue;
		}
		result.push(point);
	}
	return result;
}

export function distanceBetweenViewport(
	left: ViewportPoint,
	right: ViewportPoint,
): number {
	return Math.hypot(right.x - left.x, right.y - left.y);
}

/** Clips only the true logical endpoints; bend points stay in the path. */
export function clipContinuousRouteEndpoints(
	points: readonly ViewportPoint[],
	source: ViewportPoint,
	target: ViewportPoint,
	sourceRadius: number,
	targetRadius: number,
): ViewportPoint[] {
	const normalized = deduplicateViewportPoints(points);
	if (normalized.length < 2) return normalized;
	const direct = normalizeVector({
		x: target.x - source.x,
		y: target.y - source.y,
	}) ?? { x: 1, y: 0 };
	const first = normalized[0]!;
	const firstNext = normalized[1]!;
	const last = normalized.at(-1)!;
	const lastPrevious = normalized[normalized.length - 2]!;
	const firstDirection =
		normalizeVector({
			x: firstNext.x - first.x,
			y: firstNext.y - first.y,
		}) ?? direct;
	const lastDirection =
		normalizeVector({
			x: last.x - lastPrevious.x,
			y: last.y - lastPrevious.y,
		}) ?? direct;
	const sourceInset = Math.min(
		Math.max(0, sourceRadius),
		distanceBetweenViewport(source, firstNext) * 0.45,
	);
	const targetInset = Math.min(
		Math.max(0, targetRadius),
		distanceBetweenViewport(target, lastPrevious) * 0.45,
	);
	return deduplicateViewportPoints([
		add(source, scale(firstDirection, sourceInset)),
		...normalized.slice(1, -1),
		add(target, scale(lastDirection, -targetInset)),
	]);
}

export function sameViewportPoint(
	left: ViewportPoint,
	right: ViewportPoint,
): boolean {
	return (
		Math.abs(left.x - right.x) < 0.001 && Math.abs(left.y - right.y) < 0.001
	);
}

export function distanceSquared(
	left: ViewportPoint,
	right: { x: number; y: number },
): number {
	const dx = left.x - right.x;
	const dy = left.y - right.y;
	return dx * dx + dy * dy;
}

/** Arc-length midpoint stays independent of how a curve is subdivided. */
export function getRouteLabelAnchor(
	points: readonly ViewportPoint[],
): { position: ViewportPoint; rotation: number } | undefined {
	const lengths = points
		.slice(1)
		.map((point, i) => distanceBetweenViewport(points[i]!, point));
	const total = lengths.reduce((sum, length) => sum + length, 0);
	if (total <= 0) return undefined;
	let remaining = total / 2;
	for (let i = 0; i < lengths.length; i++) {
		const length = lengths[i]!;
		if (length <= 0) continue;
		if (remaining <= length) {
			const start = points[i]!;
			const end = points[i + 1]!;
			return {
				position: interpolateViewport(start, end, remaining / length),
				rotation: Math.atan2(end.y - start.y, end.x - start.x),
			};
		}
		remaining -= length;
	}
	return undefined;
}

export function distanceToPolyline(
	point: ViewportPoint,
	points: readonly ViewportPoint[],
): number {
	let distance = Number.POSITIVE_INFINITY;
	for (let index = 0; index < points.length - 1; index += 1) {
		const start = points[index];
		const end = points[index + 1];
		if (!start || !end) continue;
		distance = Math.min(distance, distanceToSegment(point, start, end));
	}
	return distance;
}

export function createPath(route: ParallelCanvasRoute): Path2D | undefined {
	if (typeof Path2D === 'undefined') return undefined;
	const path = new Path2D();
	traceRoute(path, route);
	return path;
}

export function traceRoute(
	context: Pick<CanvasPath, 'moveTo' | 'lineTo' | 'quadraticCurveTo'>,
	{ points, control }: ParallelCanvasRoute,
): void {
	const first = points[0];
	if (!first) return;
	context.moveTo(first.x, first.y);
	const end = points.at(-1);
	if (control && end) {
		context.quadraticCurveTo(control.x, control.y, end.x, end.y);
		return;
	}
	for (let i = 1; i < points.length; i++)
		context.lineTo(points[i]!.x, points[i]!.y);
}

export function snapToPrimaryAxis(
	candidate: ViewportPoint,
	fallback: ViewportPoint,
): ViewportPoint {
	const vector =
		Math.hypot(candidate.x, candidate.y) > 0.001 ? candidate : fallback;
	if (Math.abs(vector.x) >= Math.abs(vector.y)) {
		return { x: Math.sign(vector.x) || Math.sign(fallback.x) || 1, y: 0 };
	}
	return { x: 0, y: Math.sign(vector.y) || Math.sign(fallback.y) || 1 };
}

export function snapToFlowAxis(
	direction: FlowDirection,
	vector: ViewportPoint,
): ViewportPoint {
	const horizontal = direction === 'LR' || direction === 'RL';
	const primary = horizontal ? vector.x : vector.y;
	const fallbackSign = direction === 'RL' || direction === 'DT' ? -1 : 1;
	const sign = Math.sign(primary) || fallbackSign;
	return horizontal ? { x: sign, y: 0 } : { x: 0, y: sign };
}

export function normalize(point: ViewportPoint): ViewportPoint {
	const length = Math.hypot(point.x, point.y) || 1;
	return { x: point.x / length, y: point.y / length };
}

function add(left: ViewportPoint, right: ViewportPoint): ViewportPoint {
	return { x: left.x + right.x, y: left.y + right.y };
}

export function interpolateViewport(
	start: ViewportPoint,
	end: ViewportPoint,
	ratio: number,
): ViewportPoint {
	return {
		x: start.x + (end.x - start.x) * ratio,
		y: start.y + (end.y - start.y) * ratio,
	};
}

function scale(point: ViewportPoint, amount: number): ViewportPoint {
	return { x: point.x * amount, y: point.y * amount };
}

export function boundsOf(points: readonly ViewportPoint[]) {
	let left = Infinity,
		top = Infinity,
		right = -Infinity,
		bottom = -Infinity;
	for (const point of points) {
		left = Math.min(left, point.x);
		right = Math.max(right, point.x);
		top = Math.min(top, point.y);
		bottom = Math.max(bottom, point.y);
	}
	return { left, top, right, bottom };
}

export function intersectsViewport(
	bounds: ParallelCanvasRoute['bounds'],
	width: number,
	height: number,
): boolean {
	return !(
		bounds.right < 0 ||
		bounds.bottom < 0 ||
		bounds.left > width ||
		bounds.top > height
	);
}

export function distanceToSegment(
	point: ViewportPoint,
	start: ViewportPoint,
	end: ViewportPoint,
): number {
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const lengthSquared = dx * dx + dy * dy;
	if (lengthSquared === 0)
		return Math.hypot(point.x - start.x, point.y - start.y);
	const projection = Math.max(
		0,
		Math.min(
			1,
			((point.x - start.x) * dx + (point.y - start.y) * dy) /
				lengthSquared,
		),
	);
	return Math.hypot(
		point.x - (start.x + projection * dx),
		point.y - (start.y + projection * dy),
	);
}
