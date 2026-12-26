import {
	BasePlugin,
	ExtensionCategory,
	GraphEvent,
	register,
	type BasePluginOptions,
	type IGraphLifeCycleEvent,
	type Label,
	type RuntimeContext,
} from '@antv/g6';
import { G6LocalFocus } from './g6-local-focus';
import { G6LabelCollision } from './g6-label-collision';
import type { G6EdgeStyle, G6NodeStyle } from '@/graph/renderers/g6/g6-styles';

export const G6_LABEL_CONTROLLER_KEY = 'meta-graph-label-controller';

export interface G6LabelControllerSnapshot {
	avoidLabelOverlap?: boolean;
	priorityNodeIds?: readonly string[];
	obstacleNodeIds?: ReadonlySet<string>;
	fullLabelNodeIds?: ReadonlySet<string>;
	textBoxNodeIds?: ReadonlySet<string>;
	/** Membership and placement contain only dirty owners. */
	partial?: boolean;
	nodeIds: ReadonlySet<string>;
	edgeIds: ReadonlySet<string>;
	nodeStyle: G6NodeStyle;
	nodeStyles?: ReadonlyMap<string, G6NodeStyle>;
	edgeStyle: G6EdgeStyle;
}

export interface G6LabelControllerDirtyIds {
	nodeIds?: Iterable<string>;
	edgeIds?: Iterable<string>;
}

interface G6LabelControllerOptions extends BasePluginOptions {
	snapshot: G6LabelControllerSnapshot;
}

interface G6LabelOwner {
	attributes: Record<string, unknown>;
	getLabelStyle(
		attributes: Record<string, unknown>,
	): Record<string, unknown> | false;
	getShape<T>(name: string): T | undefined;
}

export class G6LabelController extends BasePlugin<G6LabelControllerOptions> {
	private snapshot: G6LabelControllerSnapshot & {
		nodeIds: Set<string>;
		edgeIds: Set<string>;
		nodeStyles: Map<string, G6NodeStyle>;
	};
	private readonly labelShapes = new Map<string, Label>();
	private zoomScale = 1;
	private appliedZoomScale?: number;
	private readonly collisions = new G6LabelCollision();
	readonly localFocus: G6LocalFocus;
	private excluded?: Set<string>;
	private collisionFrame?: { window: Window; id: number };
	private readonly scheduleCollisions = (): void => {
		if (!this.snapshot.avoidLabelOverlap) {
			this.collisions.clear();
			return;
		}
		if (this.collisionFrame !== undefined) return;
		const window =
			this.context.canvas.getContainer()?.ownerDocument.defaultView;
		if (!window) return;
		const id = window.requestAnimationFrame(() => {
			this.collisionFrame = undefined;
			if (!this.snapshot.avoidLabelOverlap) return;
			if (!this.excluded) {
				const excluded = new Set(this.snapshot.textBoxNodeIds);
				for (const [nodeId, style] of this.snapshot.nodeStyles) {
					if (style.labelTransform) excluded.add(nodeId);
				}
				this.excluded = excluded;
			}
			this.collisions.layout(
				this.context,
				this.localFocus.visibleLabels(this.snapshot.nodeIds),
				this.snapshot.priorityNodeIds,
				this.excluded,
				this.snapshot.obstacleNodeIds,
				true,
			);
		});
		this.collisionFrame = { window, id };
	};
	private readonly handleAfterDraw = (event: IGraphLifeCycleEvent): void => {
		this.scheduleCollisions();
		const data: unknown = event.data;
		const changes = readDataChanges(data);
		if (!changes?.length) {
			this.collisions.invalidateBounds();
			return;
		}
		const translating =
			data !== null &&
			typeof data === 'object' &&
			'stage' in data &&
			data.stage === 'translate';
		const nodeIds = new Set<string>();
		const edgeIds = new Set<string>();
		for (const change of changes) {
			const id = readChangeId(change);
			if (!id) {
				this.collisions.invalidateBounds();
				continue;
			}
			this.collisions.invalidateOwner(id);
			if (this.snapshot.nodeIds.has(id)) {
				// A retained node label inherits its parent's translation. Reapplying
				// its style rebuilds text/background unnecessarily on every force tick.
				// New/replaced labels still need our style and zoom scale applied.
				const cached = this.labelShapes.get(id);
				const retained =
					translating &&
					cached &&
					this.context.element?.getElement(id)?.getShape('label') ===
						cached;
				if (!retained) nodeIds.add(id);
			}
			if (this.snapshot.edgeIds.has(id)) edgeIds.add(id);
		}
		if (nodeIds.size === 0 && edgeIds.size === 0) return;
		this.applyIds(nodeIds, edgeIds);
	};

	constructor(context: RuntimeContext, options: G6LabelControllerOptions) {
		super(context, options);
		this.localFocus = new G6LocalFocus(context, (id) =>
			this.collisions.reset(id),
		);
		this.snapshot = ownSnapshot(options.snapshot);
		context.graph.on(GraphEvent.AFTER_DRAW, this.handleAfterDraw);
		context.graph.on(GraphEvent.AFTER_TRANSFORM, this.scheduleCollisions);
		context.graph.on(GraphEvent.AFTER_SIZE_CHANGE, this.scheduleCollisions);
	}

	updateLabels(
		snapshot: G6LabelControllerSnapshot,
		dirtyIds?: G6LabelControllerDirtyIds,
	): void {
		if (snapshot.partial && dirtyIds) {
			this.snapshot.avoidLabelOverlap = snapshot.avoidLabelOverlap;
			this.snapshot.priorityNodeIds = snapshot.priorityNodeIds;
			this.snapshot.obstacleNodeIds = snapshot.obstacleNodeIds;
			this.snapshot.fullLabelNodeIds = snapshot.fullLabelNodeIds;
			this.snapshot.textBoxNodeIds = snapshot.textBoxNodeIds;
			for (const id of dirtyIds.nodeIds ?? []) {
				if (snapshot.nodeIds.has(id)) this.snapshot.nodeIds.add(id);
				else this.snapshot.nodeIds.delete(id);
				const style = snapshot.nodeStyles?.get(id);
				if (style) this.snapshot.nodeStyles.set(id, style);
				else this.snapshot.nodeStyles.delete(id);
			}
			for (const id of dirtyIds.edgeIds ?? []) {
				if (snapshot.edgeIds.has(id)) this.snapshot.edgeIds.add(id);
				else this.snapshot.edgeIds.delete(id);
			}
		} else {
			this.snapshot = ownSnapshot(
				dirtyIds
					? mergeDirtyNodeStyles(
							this.snapshot,
							snapshot,
							dirtyIds.nodeIds,
						)
					: snapshot,
			);
		}
		if (dirtyIds) {
			this.pruneLabelShapes([
				...(dirtyIds.nodeIds ?? []),
				...(dirtyIds.edgeIds ?? []),
			]);
		} else {
			this.pruneLabelShapes();
		}
		this.excluded = undefined;
		if (dirtyIds && snapshot.partial) {
			for (const id of dirtyIds.nodeIds ?? [])
				this.collisions.invalidateOwner(id);
		} else this.collisions.invalidateBounds();
		this.scheduleCollisions();
		this.applyIds(
			dirtyIds ? (dirtyIds.nodeIds ?? []) : snapshot.nodeIds,
			dirtyIds ? (dirtyIds.edgeIds ?? []) : snapshot.edgeIds,
		);
	}

	replaceSnapshot(snapshot: G6LabelControllerSnapshot): void {
		this.snapshot = ownSnapshot(snapshot);
		this.excluded = undefined;
		this.collisions.invalidateBounds();
		this.scheduleCollisions();
		this.labelShapes.clear();
		this.appliedZoomScale = undefined;
	}

	refreshLocalFocus(): void {
		// A mode toggle can change label visibility with no G6 state patch.
		this.scheduleCollisions();
	}

	setPriorityNodeIds(ids: readonly string[]): void {
		const previous = this.snapshot.priorityNodeIds ?? [];
		if (
			previous.length === ids.length &&
			previous.every((id, i) => ids[i] === id)
		)
			return;
		this.snapshot.priorityNodeIds = ids;
		this.scheduleCollisions();
	}

	updateZoomScale(scale: number): void {
		if (!Number.isFinite(scale) || scale <= 0) return;
		if (this.appliedZoomScale === scale) return;
		this.appliedZoomScale = scale;
		this.zoomScale = scale;
		this.collisions.invalidateBounds(false);
		this.scheduleCollisions();
		for (const id of this.snapshot.nodeIds) this.scaleLabel(id);
		for (const id of this.snapshot.edgeIds) this.scaleLabel(id);
	}

	override destroy(): void {
		this.localFocus.destroy();
		this.context.graph.off(GraphEvent.AFTER_DRAW, this.handleAfterDraw);
		this.context.graph.off(
			GraphEvent.AFTER_TRANSFORM,
			this.scheduleCollisions,
		);
		this.context.graph.off(
			GraphEvent.AFTER_SIZE_CHANGE,
			this.scheduleCollisions,
		);
		if (this.collisionFrame !== undefined)
			this.collisionFrame.window.cancelAnimationFrame(
				this.collisionFrame.id,
			);
		this.collisions.clear();
		this.labelShapes.clear();
		super.destroy();
	}

	private applyIds(
		nodeIds: Iterable<string>,
		edgeIds: Iterable<string>,
	): void {
		for (const nodeId of nodeIds) {
			this.applyElement(nodeId, {
				...this.snapshot.nodeStyle,
				...this.snapshot.nodeStyles?.get(nodeId),
				...(this.snapshot.fullLabelNodeIds?.has(nodeId)
					? { labelWordWrap: false }
					: {}),
			});
		}
		for (const edgeId of edgeIds) {
			this.applyElement(edgeId, this.snapshot.edgeStyle);
		}
	}

	private applyElement(id: string, style: G6NodeStyle | G6EdgeStyle): void {
		const element = this.context.element?.getElement(id) as
			G6LabelOwner | undefined;
		const label = element?.getShape<Label>('label');
		if (!element || !label || typeof element.getLabelStyle !== 'function') {
			this.labelShapes.delete(id);
			return;
		}
		this.labelShapes.set(id, label);
		const attributes = { ...element.attributes };
		// setData() merges styles for stable ids. Remove layout-owned label fields
		// before asking G6 to resolve the current label so omitted Arc/HEB values
		// cannot survive in Graph, Flow, or an unrotated Arc configuration.
		delete attributes.labelFontFamily;
		delete attributes.labelTransform;
		delete attributes.labelTextAlign;
		delete attributes.labelTextBaseline;
		const labelStyle = element.getLabelStyle({
			...attributes,
			...style,
		});
		if (!labelStyle) return;
		this.collisions.reset(id);
		label.update(labelStyle);
		this.localFocus.repaint(id);
		label.setLocalScale(
			this.snapshot.textBoxNodeIds?.has(id) ? 1 : this.zoomScale,
		);
	}

	private scaleLabel(id: string): void {
		let label = this.labelShapes.get(id);
		if (!label) {
			const element = this.context.element?.getElement(id) as
				G6LabelOwner | undefined;
			label = element?.getShape<Label>('label');
			if (!label) return;
			this.labelShapes.set(id, label);
		}
		label.setLocalScale(
			this.snapshot.textBoxNodeIds?.has(id) ? 1 : this.zoomScale,
		);
	}

	private pruneLabelShapes(
		ids: Iterable<string> = this.labelShapes.keys(),
	): void {
		for (const id of ids) {
			if (
				!this.snapshot.nodeIds.has(id) &&
				!this.snapshot.edgeIds.has(id)
			) {
				this.labelShapes.delete(id);
			}
		}
	}
}

function ownSnapshot(snapshot: G6LabelControllerSnapshot) {
	return {
		...snapshot,
		nodeIds: new Set(snapshot.nodeIds),
		edgeIds: new Set(snapshot.edgeIds),
		nodeStyles: new Map(snapshot.nodeStyles),
	};
}

function mergeDirtyNodeStyles(
	previous: G6LabelControllerSnapshot,
	next: G6LabelControllerSnapshot,
	dirtyNodeIds: Iterable<string> = [],
): G6LabelControllerSnapshot {
	const nodeStyles = new Map(previous.nodeStyles);
	for (const nodeId of nodeStyles.keys())
		if (!next.nodeIds.has(nodeId)) nodeStyles.delete(nodeId);
	for (const nodeId of dirtyNodeIds) {
		const style = next.nodeStyles?.get(nodeId);
		if (style) nodeStyles.set(nodeId, style);
		else nodeStyles.delete(nodeId);
	}
	return { ...next, nodeStyles };
}

function readDataChanges(data: unknown): readonly unknown[] | undefined {
	if (!data || typeof data !== 'object' || !('dataChanges' in data)) {
		return undefined;
	}
	return Array.isArray(data.dataChanges) ? data.dataChanges : undefined;
}

function readChangeId(change: unknown): string | undefined {
	if (!change || typeof change !== 'object' || !('value' in change)) {
		return undefined;
	}
	const value = change.value;
	if (!value || typeof value !== 'object' || !('id' in value)) {
		return undefined;
	}
	return typeof value.id === 'string' ? value.id : undefined;
}

register(ExtensionCategory.PLUGIN, G6_LABEL_CONTROLLER_KEY, G6LabelController);
