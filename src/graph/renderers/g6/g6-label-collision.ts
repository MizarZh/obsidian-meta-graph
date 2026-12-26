import type { Label, RuntimeContext } from '@antv/g6';

interface Box {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/** Screen-space cells keep collision checks local even when many labels fit. */
class LabelGrid {
	private readonly buckets = new Map<number, Box[]>();
	private columns = 0;
	private readonly boxes: Box[] = [];
	private used = 0;
	private readonly cells: number[] = [];
	reset(width: number) {
		const columns = Math.ceil(width / 64) + 1;
		if (columns !== this.columns || this.buckets.size > 4096)
			this.buckets.clear();
		else for (const bucket of this.buckets.values()) bucket.length = 0;
		this.used = 0;
		this.columns = columns;
	}
	reserve(
		left: number,
		top: number,
		right: number,
		bottom: number,
		force = false,
	): boolean {
		// Reuse only numeric rectangles. Rejected placements share the next slot.
		const box = this.boxes[this.used] ?? { left, top, right, bottom };
		box.left = left;
		box.top = top;
		box.right = right;
		box.bottom = bottom;
		const cells = this.cells;
		cells.length = 0;
		for (
			let y = Math.floor(box.top / 32);
			y <= Math.floor(box.bottom / 32);
			y++
		) {
			for (
				let x = Math.floor(box.left / 64);
				x <= Math.floor(box.right / 64);
				x++
			) {
				const key = y * this.columns + x;
				const entries = this.buckets.get(key);
				if (!force && entries) {
					for (const other of entries) {
						if (
							other.left < box.right &&
							other.right > box.left &&
							other.top < box.bottom &&
							other.bottom > box.top
						)
							return false;
					}
				}
				cells.push(key);
			}
		}
		if (this.used < 4096) this.boxes[this.used++] = box;
		for (const key of cells) {
			const entries = this.buckets.get(key);
			if (entries) entries.push(box);
			else this.buckets.set(key, [box]);
		}
		return true;
	}
}

interface Adjustment {
	label: Label;
	hidden: boolean;
	dx: number;
	dy: number;
}

function setHidden(label: Label, hidden: boolean) {
	// G6 compound shapes do not inherit visibility with CSS parsing disabled.
	label.forEach((shape) => {
		if ('style' in shape)
			(shape.style as { visibility: string }).visibility = hidden
				? 'hidden'
				: 'visible';
	});
}

function restore({ label, hidden, dx, dy }: Adjustment) {
	if (label.destroyed) return;
	if (hidden) setHidden(label, false);
	if (dx || dy) label.translate(-dx, -dy);
}

/** Only touch label subshapes; no graph data edits or follow-up G6 draws. */
export class G6LabelCollision {
	// Camera changes only reproject this geometry. A G6 draw or snapshot
	// change can move, hide, or replace owners and invalidates the cache.
	private readonly grid = new LabelGrid();
	private pass = 0;
	private readonly geometry = new Map<
		string,
		{
			x: number;
			y: number;
			radius: number;
			label?: Label;
			pass: number;
			px: number;
			py: number;
		}
	>();
	private readonly adjusted = new Map<string, Adjustment>();
	// Camera panning leaves world-space label geometry unchanged. Keep the
	// unadjusted bounds so our own translations never accumulate rounding error.
	private revision = 0;
	private readonly bounds = new WeakMap<
		Label,
		{
			left: number;
			top: number;
			width: number;
			height: number;
			revision: number;
		}
	>();

	invalidateBounds(ownersChanged = true) {
		if (ownersChanged) this.geometry.clear();
		this.revision++;
	}

	invalidateOwner(id: string) {
		const label = this.geometry.get(id)?.label;
		const previous = label && this.bounds.get(label);
		if (previous) previous.revision = -1;
		this.geometry.delete(id);
	}

	reset(id: string) {
		const adjustment = this.adjusted.get(id);
		if (adjustment) {
			restore(adjustment);
			this.adjusted.delete(id);
		}
	}

	clear() {
		this.invalidateBounds();
		for (const adjustment of this.adjusted.values()) restore(adjustment);
		this.adjusted.clear();
	}

	layout(
		context: RuntimeContext,
		ids: ReadonlySet<string>,
		priority: readonly string[] = [],
		excluded?: ReadonlySet<string>,
		obstacles?: ReadonlySet<string>,
		reuseBounds = false,
	) {
		if (!reuseBounds) this.invalidateBounds();
		const [width, height] = context.graph.getSize();
		const zoom = context.graph.getZoom();
		if (!(width > 8 && height > 8 && zoom > 0)) return;
		const [originX = 0, originY = 0] = context.graph.getCanvasByViewport([
			0, 0,
		]);
		const grid = this.grid;
		grid.reset(width);
		const pass = ++this.pass;
		for (const [id, adjustment] of this.adjusted) {
			if (ids.has(id) && !excluded?.has(id)) continue;
			restore(adjustment);
			this.adjusted.delete(id);
		}
		const ordered = priority.length
			? new Set([...priority.filter((id) => ids.has(id)), ...ids])
			: ids;
		// Visit each owner once. Large scenes stay bounded by the existing label budget.
		const owners = obstacles && obstacles.size <= 1000 ? obstacles : ids;
		for (const id of owners) {
			if (excluded?.has(id)) continue;
			let entry = this.geometry.get(id);
			if (!entry) {
				const owner = context.element?.getElement(id);
				if (!owner?.isVisible()) continue;
				const [x = 0, y = 0] = owner.getPosition();
				const size = (
					owner.attributes as { size?: unknown } | undefined
				)?.size;
				entry = {
					x,
					y,
					radius: typeof size === 'number' ? size / 2 : 0,
					label: owner.getShape<Label>('label'),
					pass: 0,
					px: 0,
					py: 0,
				};
				this.geometry.set(id, entry);
			}
			const px = (entry.x - originX) * zoom;
			const py = (entry.y - originY) * zoom;
			const radius = entry.radius * zoom;
			if (
				radius > 0 &&
				px + radius >= 0 &&
				py + radius >= 0 &&
				px - radius <= width &&
				py - radius <= height
			) {
				grid.reserve(
					Math.max(0, px - radius),
					Math.max(0, py - radius),
					Math.min(width, px + radius),
					Math.min(height, py + radius),
					true,
				);
			}
			entry.pass = pass;
			entry.px = px;
			entry.py = py;
		}
		for (const id of ordered) {
			const candidate = this.geometry.get(id);
			if (
				candidate?.pass !== pass ||
				!candidate.label ||
				candidate.label.destroyed
			)
				continue;
			const { label, px, py } = candidate;
			const radius = candidate.radius * zoom;
			let previous = this.adjusted.get(id);
			if (previous && previous.label !== label) {
				restore(previous);
				this.adjusted.delete(id);
				previous = undefined;
			}
			const oldX = previous?.dx ?? 0;
			const oldY = previous?.dy ?? 0;
			let hidden = px < 0 || py < 0 || px > width || py > height;
			let dx = 0,
				dy = 0;
			if (!hidden) {
				let bounds = this.bounds.get(label);
				if (bounds?.revision !== this.revision) {
					const last = bounds;
					const { min, max } = label.getBounds();
					bounds = {
						revision: this.revision,
						left: min[0] - oldX,
						top: min[1] - oldY,
						width: max[0] - min[0],
						height: max[1] - min[1],
					};
					if (!(
						bounds.width > 0 &&
						bounds.height > 0 &&
						Number.isFinite(bounds.width + bounds.height)
					))
						continue;
					// G6 stores transforms in float32. Inverse translations can
					// drift by a few millionths and flip a touching collision.
					if (
						last &&
						Math.abs(last.left - bounds.left) * zoom < 0.001 &&
						Math.abs(last.top - bounds.top) * zoom < 0.001 &&
						Math.abs(last.width - bounds.width) * zoom < 0.001 &&
						Math.abs(last.height - bounds.height) * zoom < 0.001
					) {
						last.revision = this.revision;
						bounds = last;
					} else this.bounds.set(label, bounds);
				}
				const w = bounds.width * zoom;
				const h = bounds.height * zoom;
				if (!(w > 0 && h > 0 && Number.isFinite(w + h))) continue;
				const left = (bounds.left - originX) * zoom;
				const top = (bounds.top - originY) * zoom;
				const clampX = (value: number) =>
					Math.max(4, Math.min(value, width - w - 4));
				const clampY = (value: number) =>
					Math.max(4, Math.min(value, height - h - 4));
				const reserve = (x: number, y: number, force = false) =>
					grid.reserve(
						x - 3,
						y - 2,
						Math.min(width, x + w + 3),
						Math.min(height, y + h + 2),
						force,
					);
				// Preserve the first legal candidate for forced priority placement.
				// Most labels fit at their anchor, so only compute alternatives on demand.
				let firstX: number | undefined;
				let firstY = 0;
				const tryPlace = (x: number, y: number) => {
					if (firstX === undefined) {
						firstX = x;
						firstY = y;
					}
					if (!reserve(x, y)) return false;
					dx = (x - left) / zoom;
					dy = (y - top) / zoom;
					return true;
				};
				const anchored = left >= 4 && left + w <= width - 4;
				let placed = anchored && tryPlace(left, clampY(top));
				if (!placed && radius > 0) {
					const right = px + radius + 5;
					const before = px - radius - 5 - w;
					const side = (x: number) =>
						x >= 4 &&
						x + w <= width - 4 &&
						tryPlace(x, clampY(py - h / 2));
					const vertical = (y: number) =>
						y >= 4 &&
						y + h <= height - 4 &&
						tryPlace(clampX(px - w / 2), y);
					placed =
						(left + w / 2 >= px
							? side(right) || side(before)
							: side(before) || side(right)) ||
						vertical(py - radius - 5 - h) ||
						vertical(py + radius + 5);
				}
				if (!placed && !anchored)
					placed = tryPlace(clampX(left), clampY(top));
				if (!placed && firstX !== undefined && priority.includes(id)) {
					reserve(firstX, firstY, true);
					dx = (firstX - left) / zoom;
					dy = (firstY - top) / zoom;
					placed = true;
				}
				hidden = !placed;
			}
			if (hidden !== (previous?.hidden ?? false))
				setHidden(label, hidden);
			// A pure pan can change the last bits of an otherwise identical
			// offset. Keep the applied value so a later reset is exact.
			if (
				Math.abs(dx - oldX) * zoom < 1e-6 &&
				Math.abs(dy - oldY) * zoom < 1e-6
			) {
				dx = oldX;
				dy = oldY;
			} else label.translate(dx - oldX, dy - oldY);
			if (
				previous &&
				previous.hidden === hidden &&
				oldX === dx &&
				oldY === dy
			)
				continue;
			if (hidden || dx || dy)
				this.adjusted.set(id, { label, hidden, dx, dy });
			else this.adjusted.delete(id);
		}
	}
}
