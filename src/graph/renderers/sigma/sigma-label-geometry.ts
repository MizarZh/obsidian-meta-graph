import type { LabelPosition } from '@/core/types';

/** Keeps label zoom independent from each node's own visual size. */
export function getZoomAwareLabelSize(
	baseLabelSize: number,
	scaleSize: ((size: number) => number) | undefined,
	scaleWithZoom: boolean,
): number {
	return scaleWithZoom && scaleSize
		? scaleSize(baseLabelSize)
		: baseLabelSize;
}

export function getRotatedNodeLabelBox(
	nodeSize: number,
	width: number,
	height: number,
	paddingX: number,
	gap: number,
	direction: 1 | -1,
	position: LabelPosition,
): {
	x: number;
	y: number;
	textX: number;
	textY: number;
	textAlign: CanvasTextAlign;
} {
	const outward = direction > 0 ? 1 : -1;
	if (position === 'center') {
		return {
			x: -width / 2,
			y: -height / 2,
			textX: 0,
			textY: 0,
			textAlign: 'center',
		};
	}
	if (position === 'left') {
		const x = outward > 0 ? -nodeSize - gap - width : nodeSize + gap;
		return {
			x,
			y: -height / 2,
			textX: x + (outward > 0 ? width - paddingX : paddingX),
			textY: 0,
			textAlign: outward > 0 ? 'right' : 'left',
		};
	}
	if (position === 'top') {
		return {
			x: -width / 2,
			y: -nodeSize - gap - height,
			textX: 0,
			textY: -nodeSize - gap - height / 2,
			textAlign: 'center',
		};
	}
	if (position === 'bottom') {
		return {
			x: -width / 2,
			y: nodeSize + gap,
			textX: 0,
			textY: nodeSize + gap + height / 2,
			textAlign: 'center',
		};
	}
	const x = outward > 0 ? nodeSize + gap : -nodeSize - gap - width;
	return {
		x,
		y: -height / 2,
		textX: x + (outward > 0 ? paddingX : width - paddingX),
		textY: 0,
		textAlign: outward > 0 ? 'left' : 'right',
	};
}

export function getNodeLabelBox(
	nodeX: number,
	nodeY: number,
	nodeSize: number,
	width: number,
	height: number,
	paddingX: number,
	position: LabelPosition,
	gap = 5,
): {
	x: number;
	y: number;
	textX: number;
	textY: number;
	textAlign: CanvasTextAlign;
} {
	if (position === 'center') {
		return {
			x: nodeX - width / 2,
			y: nodeY - height / 2,
			textX: nodeX,
			textY: nodeY,
			textAlign: 'center',
		};
	}
	if (position === 'left') {
		const textX = nodeX - nodeSize - gap;
		return {
			x: textX - width + paddingX,
			y: nodeY - height / 2,
			textX,
			textY: nodeY,
			textAlign: 'right',
		};
	}
	if (position === 'top') {
		const y = nodeY - nodeSize - gap - height;
		return {
			x: nodeX - width / 2,
			y,
			textX: nodeX,
			textY: y + height / 2,
			textAlign: 'center',
		};
	}
	if (position === 'bottom') {
		const y = nodeY + nodeSize + gap;
		return {
			x: nodeX - width / 2,
			y,
			textX: nodeX,
			textY: y + height / 2,
			textAlign: 'center',
		};
	}
	const textX = nodeX + nodeSize + gap;
	return {
		x: textX - paddingX,
		y: nodeY - height / 2,
		textX,
		textY: nodeY,
		textAlign: 'left',
	};
}

interface LabelBounds {
	nodeId?: string;
	x: number;
	y: number;
	width: number;
	height: number;
}

/** Per-frame screen-space occupancy for ordinary, axis-aligned labels. */
export class SigmaLabelOccupancy {
	private readonly cells = new Map<number, Map<number, LabelBounds[]>>();

	private indexed = false;
	// The hover canvas must use the same side chosen by the label pass.
	readonly highlightedPlacements = new Map<
		string,
		{ side: LabelPosition; extraGap: number }
	>();

	constructor(
		private readonly indexNodes?: (grid: SigmaLabelOccupancy) => void,
	) {}

	clear(): void {
		this.indexed = false;
		this.cells.clear();
		this.highlightedPlacements.clear();
	}

	reserveNode(nodeId: string, x: number, y: number, radius: number): void {
		this.insert({
			nodeId,
			x: x - radius,
			y: y - radius,
			width: radius * 2,
			height: radius * 2,
		});
	}

	place(box: LabelBounds, owner?: string, avoidNodes = true): boolean {
		if (avoidNodes && !this.indexed) {
			this.indexed = true;
			this.indexNodes?.(this);
		}
		return this.insert(box, owner, avoidNodes);
	}

	private insert(
		box: LabelBounds,
		owner?: string,
		avoidNodes = true,
	): boolean {
		const left = Math.floor(box.x / 64);
		const right = Math.floor((box.x + box.width) / 64);
		const top = Math.floor(box.y / 64);
		const bottom = Math.floor((box.y + box.height) / 64);
		// Avoid unbounded work on malformed geometry or untruncated text.
		if (
			!Number.isSafeInteger(left) ||
			!Number.isSafeInteger(right) ||
			!Number.isSafeInteger(top) ||
			!Number.isSafeInteger(bottom) ||
			right - left > 128 ||
			bottom - top > 128
		)
			return true;
		// Probe before insertion so rejected labels never reserve partial cells.
		for (let x = left; x <= right; x++) {
			if (box.nodeId !== undefined) break;
			const column = this.cells.get(x);
			if (!column) continue;
			for (let y = top; y <= bottom; y++) {
				const cell = column.get(y);
				if (!cell) continue;
				for (const other of cell) {
					if (
						other.nodeId !== undefined &&
						(!avoidNodes || other.nodeId === owner)
					)
						continue;
					if (
						other.x < box.x + box.width &&
						box.x < other.x + other.width &&
						other.y < box.y + box.height &&
						box.y < other.y + other.height
					)
						return false;
				}
			}
		}
		for (let x = left; x <= right; x++) {
			let column = this.cells.get(x);
			if (!column) {
				column = new Map<number, LabelBounds[]>();
				this.cells.set(x, column);
			}
			for (let y = top; y <= bottom; y++) {
				const cell = column.get(y);
				if (cell) cell.push(box);
				else column.set(y, [box]);
			}
		}
		return true;
	}
}

/** Keep the label's anchor and background together when a panel narrows the canvas. */
export function getViewportNodeLabelBox(
	node: { x: number; y: number; size: number },
	width: number,
	height: number,
	paddingX: number,
	position: LabelPosition,
	gap: number,
	viewportWidth: number,
	viewportHeight: number,
): ReturnType<typeof getNodeLabelBox> {
	const at = (side: LabelPosition) =>
		getNodeLabelBox(
			node.x,
			node.y,
			node.size,
			width,
			height,
			paddingX,
			side,
			gap,
		);
	let box = at(position);
	if (
		!(viewportWidth > 0 && viewportHeight > 0) ||
		node.x < 0 ||
		node.x > viewportWidth ||
		node.y < 0 ||
		node.y > viewportHeight
	)
		return box;
	const margin = 4;
	if (
		(position === 'right' || position === 'auto') &&
		box.x + width > viewportWidth - margin
	)
		box = at('left');
	else if (position === 'left' && box.x < margin) box = at('right');
	else if (position === 'top' && box.y < margin) box = at('bottom');
	else if (position === 'bottom' && box.y + height > viewportHeight - margin)
		box = at('top');
	const dx =
		Math.max(margin, Math.min(box.x, viewportWidth - width - margin)) -
		box.x;
	const dy =
		Math.max(margin, Math.min(box.y, viewportHeight - height - margin)) -
		box.y;
	box.x += dx;
	box.textX += dx;
	box.y += dy;
	box.textY += dy;
	return box;
}
