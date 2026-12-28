import type { FlowCell, StableFlowGrid } from '@/layouts/stable-flow-grid';

// Branch centers can be half a slot apart across layers. Index each half
// slot, leaving half the lane gap on either side of every reserved frame.
function corridors(
	cells: Iterable<FlowCell>,
	unit: number,
	from?: FlowCell,
	to?: FlowCell,
) {
	const blocked = new Set<number>();
	const borders = new Set<number>();
	for (const cell of cells) {
		const center = Math.round(cell.cross / unit);
		const left = center - cell.span,
			right = center + cell.span;
		for (let i = left + 1; i < right; i++) blocked.add(i);
		// Prefer visible space outside an unrelated branch to threading
		// through its tightly packed nodes, but allow a short cut if needed.
		if (
			from &&
			to &&
			from.branch !== to.branch &&
			cell.branch !== from.branch &&
			cell.branch !== to.branch
		) {
			borders.add(left);
			borders.add(right);
		}
	}
	const nearest = new Map<number, number>();
	for (const first of blocked) {
		if (blocked.has(first - 1)) continue;
		let end = first + 1;
		while (blocked.has(end)) end++;
		for (let i = first; i < end; i++)
			nearest.set(i, i - first + 1 <= end - i ? first - 1 : end);
	}
	return {
		free: (row: number) => nearest.get(row) ?? row,
		penalty: (row: number) => (borders.has(row) ? 1 : 0),
	};
}

export function branchCorridors(grid: StableFlowGrid) {
	const unit = grid.step / 2;
	const fallback = corridors(grid.cells.values(), unit);
	const layers = new Map<number, FlowCell[]>();
	for (const cell of grid.cells.values()) {
		const layer = layers.get(cell.layer);
		if (layer) layer.push(cell);
		else layers.set(cell.layer, [cell]);
	}
	let budget = 1_000_000;
	function between(from: FlowCell, to: FlowCell) {
		const cells: FlowCell[] = [];
		let work = to.layer - from.layer;
		if (work > Math.min(4096, budget)) return fallback;
		for (let i = from.layer + 1; i < to.layer; i++) {
			for (const cell of layers.get(i) ?? []) {
				work += 2 * cell.span;
				if (work > Math.min(4096, budget)) {
					budget -= work;
					return fallback;
				}
				cells.push(cell);
			}
		}
		budget -= work;
		return corridors(cells, unit, from, to);
	}
	return { fallback, between };
}
