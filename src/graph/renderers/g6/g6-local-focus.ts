import {
	GraphEvent,
	type IElementLifeCycleEvent,
	type RuntimeContext,
} from '@antv/g6';

type Mask = 'fill' | 'stroke' | 'edge';

interface Shape {
	style: Record<string, unknown>;
	forEach(visit: (shape: Shape) => void): void;
}

interface Owner extends Shape {
	attributes: Record<string, unknown>;
	getShape(name: string): Shape | undefined;
}

/**
 * Keep emphasis and geometry in G6 states. Only paint the background directly.
 * G6 keeps the current unmasked paint on the owner, so restoring a retained
 * shape also picks up any palette, selection or visibility edits made meanwhile.
 */
export class G6LocalFocus {
	private readonly masked = new Map<string, Mask>();
	private mutedNode = '';

	constructor(
		private readonly context: RuntimeContext,
		private readonly resetLabel: (id: string) => void,
	) {}

	setMutedNode(color: string): void {
		if (this.mutedNode === color) return;
		this.mutedNode = color;
		for (const [id, mask] of this.masked)
			if (mask !== 'edge') this.paint(id, mask, true);
	}

	visibleLabels(ids: ReadonlySet<string>): ReadonlySet<string> {
		if (!this.masked.size) return ids;
		const visible = new Set<string>();
		for (const id of ids)
			if (this.masked.get(id) !== 'fill') visible.add(id);
		return visible;
	}

	set(id: string, mask?: Mask): void {
		const previous = this.masked.get(id);
		if (previous === mask) return;
		if (previous) this.paint(id, previous, false);
		if (mask) {
			if (mask === 'fill') this.resetLabel(id);
			if (!this.masked.size) this.bind();
			this.masked.set(id, mask);
			this.paint(id, mask, true);
		} else {
			this.masked.delete(id);
			if (!this.masked.size) this.unbind();
		}
	}

	clear(): void {
		for (const [id, mask] of this.masked) this.paint(id, mask, false);
		this.destroy();
	}

	// G6 also updates edges implicitly when their endpoint moves or resizes.
	// Those IDs are absent from AFTER_DRAW.dataChanges.
	private readonly afterElementChange = (
		event: IElementLifeCycleEvent,
	): void => {
		if (this.masked.size && event.data.id) this.repaint(event.data.id);
	};

	repaint(id: string): void {
		const mask = this.masked.get(id);
		if (mask) this.paint(id, mask, true);
	}

	private paint(id: string, mask: Mask, active: boolean): void {
		const owner = this.context.element?.getElement(id) as unknown as
			Owner | undefined;
		if (!owner) return;
		const visibility = active
			? 'hidden'
			: (owner.attributes.visibility ?? 'visible');
		if (mask !== 'edge') {
			const key = owner.getShape('key');
			if (key)
				key.style[mask] = active
					? this.mutedNode
					: owner.attributes[mask];
			// Flow text boxes keep their contents visible, as in the G6 state style.
			if (mask === 'stroke') return;
		}
		// With G6 CSS parsing disabled, visibility must reach every subshape
		// including label backgrounds and both arrow markers. Leave the owner
		// untouched so the next G6 update never inherits our temporary mask.
		const target = mask === 'edge' ? owner : owner.getShape('label');
		target?.forEach((shape) => {
			if (shape !== owner) shape.style.visibility = visibility;
		});
	}

	private bind(): void {
		this.context.graph.on(
			GraphEvent.AFTER_ELEMENT_CREATE,
			this.afterElementChange,
		);
		this.context.graph.on(
			GraphEvent.AFTER_ELEMENT_UPDATE,
			this.afterElementChange,
		);
	}

	private unbind(): void {
		this.context.graph.off(
			GraphEvent.AFTER_ELEMENT_CREATE,
			this.afterElementChange,
		);
		this.context.graph.off(
			GraphEvent.AFTER_ELEMENT_UPDATE,
			this.afterElementChange,
		);
	}

	destroy(): void {
		if (this.masked.size) this.unbind();
		this.masked.clear();
	}
}
