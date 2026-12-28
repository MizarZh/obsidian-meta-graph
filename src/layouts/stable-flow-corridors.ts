import type { FlowCell, StableFlowGrid } from '@/layouts/stable-flow-grid';

interface Interval {
	left: number;
	right: number;
	branch: number | undefined;
}

// Packed branches occupy a compact half-slot grid. Index each frame once,
// including both borders where the center of a lane can safely pass.
export function branchCorridors(grid: StableFlowGrid) {
	const unit = grid.step / 2;
	const layers: Interval[][] = [];
	let min = 0,
		max = 0;
	for (const cell of grid.cells.values()) {
		const center = Math.round(cell.cross / unit);
		const left = center - cell.span,
			right = center + cell.span;
		min = Math.min(min, left);
		max = Math.max(max, right);
		(layers[cell.layer] ??= []).push({ left, right, branch: cell.branch });
	}
	const size = max - min + 1;
	const blocked = new Uint32Array(size);
	const borders = new Uint32Array(size);
	const nearest = new Int32Array(size);
	for (const layer of layers) {
		if (!layer) continue;
		for (const { left, right } of layer)
			blocked.fill(1, left + 1 - min, right - min);
	}
	for (let i = 0; i < size;) {
		if (!blocked[i]) {
			i++;
			continue;
		}
		const first = i;
		while (blocked[i]) i++;
		for (let j = first; j < i; j++)
			nearest[j] = j - first + 1 <= i - j ? first - 1 - j : i - j;
	}
	const fallback = {
		free: (row: number) => row + (nearest[row - min] ?? 0),
		blocked: (row: number) => !!nearest[row - min],
		penalty: () => 0,
	};

	// Each query consumes the scratch view immediately. Stamps avoid clearing
	// the entire chart and allocating a set of occupied rows for each link.
	let stamp = 1;
	const local = {
		blocked: (row: number) => blocked[row - min] === stamp,
		penalty: (row: number) => (borders[row - min] === stamp ? 1 : 0),
		free(row: number) {
			for (let distance = 0; ; distance++) {
				if (!local.blocked(row - distance)) return row - distance;
				if (!local.blocked(row + distance)) return row + distance;
			}
		},
	};
	let budget = 1_000_000;
	function between(from: FlowCell, to: FlowCell) {
		const limit = Math.min(4096, budget);
		let work = to.layer - from.layer;
		if (work > limit) return fallback;
		stamp++;
		for (let i = from.layer + 1; i < to.layer; i++) {
			const layer = layers[i];
			if (!layer) continue;
			for (const { left, right, branch } of layer) {
				work += right - left;
				if (work > limit) {
					budget -= work;
					return fallback;
				}
				blocked.fill(stamp, left + 1 - min, right - min);
				if (
					from.branch !== to.branch &&
					branch !== from.branch &&
					branch !== to.branch
				) {
					borders[left - min] = borders[right - min] = stamp;
				}
			}
		}
		budget -= work;
		return local;
	}
	return { fallback, between };
}
