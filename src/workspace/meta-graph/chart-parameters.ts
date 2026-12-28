import {
	DEFAULT_FLOW_CORNER_RADIUS,
	MAX_FLOW_CORNER_RADIUS,
} from '@/workspace/meta-graph/constants';
import { clampNumber, readFiniteNumber } from '@/workspace/meta-graph/utils';

export function clampUnitInterval(value: number): number {
	return clampNumber(value, 0, 1);
}

export function clampCubeFaceOpacity(value: number): number {
	return clampNumber(value, 0.05, 1);
}

export function clampCubeSize(value: number): number {
	return clampNumber(value, 120, 320);
}

export function normalizeForceSetting(
	value: unknown,
	fallback: number,
): number {
	const normalized = readFiniteNumber(value, fallback);
	return normalized >= 0 ? normalized : fallback;
}

export function normalizeFlowCornerRadius(
	value: unknown,
	fallback = DEFAULT_FLOW_CORNER_RADIUS,
): number {
	const fallbackRadius =
		typeof fallback === 'number' &&
		Number.isFinite(fallback) &&
		fallback >= 0
			? Math.min(fallback, MAX_FLOW_CORNER_RADIUS)
			: DEFAULT_FLOW_CORNER_RADIUS;
	if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
		return fallbackRadius;
	}
	return Math.min(value, MAX_FLOW_CORNER_RADIUS);
}
