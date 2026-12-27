import {
	isHiddenFlowShortcut,
	type FlowShortcutState,
} from './sigma-hover-policy';
import type { PlanarEdgeRoute } from '@/layouts/planar-geometry';
import { clipFlowTextBoxRoute } from '@/graph/flow-text-box';
import { createEdgeLabelDrawer } from './sigma-label-rendering';
import Sigma from 'sigma';
import type { FlowDirection } from '@/core/types';
import type {
	FlowRouteKind,
	RuntimeEdgeAttributes,
	RuntimeGraph,
	RuntimeNodeAttributes,
} from '@/graph/model/graphology-adapter';
import {
	getCanonicalParallelLane,
	parallelCurveOffset,
} from '@/graph/model/parallel-edges';
import {
	EDGE_CHEVRON_WING_RATIO,
	resolveEdgeVisualMetrics,
	type EdgeVisualMetrics,
	type EdgeVisualMetricsOptions,
} from '@/graph/renderers/sigma/sigma-edge-visual-metrics';
import { isCanvasParallelEdge } from '@/graph/renderers/sigma/sigma-parallel-edge-policy';
import { FlowCrossings, paintFlowGaps, type FlowGap } from './flow-crossings';
import { createParallelCurveRoute } from './sigma-parallel-curve';
import { CanvasTextWidthCache } from '@/graph/renderers/sigma/canvas-text-metrics';

const EDGE_MUTATIONS = [
	'edgeAdded',
	'edgeDropped',
	'edgesCleared',
	'cleared',
] as const;
const LAYER_ID = 'parallel-edges';
const HIT_CELL_SIZE = 64;
const ENDPOINT_STUB_PX = 8;
// Keep the shield narrower than the minimum parallel-lane spacing so adjacent
// focused links remain distinguishable while crossing fragments are covered.
const FOCUS_EDGE_CLEARANCE_PX = 1;
const CROSSING_SETTLE_MS = 64;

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

interface ParallelEdgeVisual {
	kind: 'canvas';
	edgeId: string;
	runtimeEdgeIds: string[];
	source: string;
	target: string;
	attributes: RuntimeEdgeAttributes;
	directed: boolean;
}

interface NativeEdgeSegment extends NativeEdgeSegmentDescriptor {
	attributes: RuntimeEdgeAttributes;
	directed: boolean;
}

interface NativeEdgeVisual {
	kind: 'native';
	edgeId: string;
	source: string;
	target: string;
	attributes: RuntimeEdgeAttributes;
	directed: boolean;
	segments: NativeEdgeSegment[];
}

type EdgeVisual = ParallelEdgeVisual | NativeEdgeVisual;

interface CachedRoute {
	fastSignature?: string;
	signature: string | readonly unknown[];
	route: ParallelCanvasRoute;
	path?: Path2D;
}

interface VisibleRoute {
	visual: EdgeVisual;
	route: ParallelCanvasRoute;
	path?: Path2D;
	metrics: EdgeVisualMetrics;
}

interface HitSegment {
	visible: VisibleRoute;
	start: ViewportPoint;
	end: ViewportPoint;
}

interface ParallelEdgeLabelStyle {
	background: string;
}

export interface NativeEdgeSegmentDescriptor {
	runtimeEdgeId: string;
	source: string;
	target: string;
}

export interface OrderedNativeEdgeSegmentDescriptor extends NativeEdgeSegmentDescriptor {
	reversed: boolean;
}

export interface ParallelEdgeLayerState {
	flowShortcuts?: FlowShortcutState;
	parallelEdgeStyle?: 'straight' | 'curve';
	localHover?: boolean;
	activeHoverNodeId?: string;
	pinnedNodeId?: string;
	forceMotionActive?: boolean;
	selectedEdgeId?: string;
	hoveredEdgeId?: string;
	selectedEdgeColor: string;
	mutedEdgeColor: string;
	background?: string;
}

interface CrossingFrame {
	routes: ReadonlyMap<string, PlanarEdgeRoute>;
	shortcuts?: ReadonlySet<string>;
	key: string;
	gaps: FlowGap[];
}

export class SigmaParallelEdgeLayer {
	private readonly canvas: HTMLCanvasElement;
	private readonly context: CanvasRenderingContext2D;
	private readonly routeCache = new Map<string, CachedRoute>();
	private geometryGraph?: RuntimeGraph;
	private geometryNodes = new Map<string, readonly number[]>();
	private geometryRevision = 0;
	private geometryFrame?: string;
	private indexedRoutes?: VisibleRoute[];
	private crossingFrame?: CrossingFrame;
	private crossingCamera?: string;
	private crossingTimer?: number;

	/** One linear geometry scan per frame; hover never walks every edge's bends. */
	private syncGeometryFrame(graph: RuntimeGraph): void {
		if (
			this.geometryGraph !== graph ||
			this.geometryNodes.size !== graph.order
		) {
			this.geometryNodes.clear();
			this.geometryGraph = graph;
			this.geometryRevision++;
		}
		graph.forEachNode((id, node) => {
			const old = this.geometryNodes.get(id);
			const width = node.flowTextBox?.width ?? 0,
				height = node.flowTextBox?.height ?? 0;
			if (
				!old ||
				old[0] !== node.x ||
				old[1] !== node.y ||
				old[2] !== width ||
				old[3] !== height
			) {
				this.geometryNodes.set(id, [node.x, node.y, width, height]);
				this.geometryRevision++;
			}
		});
		const origin = this.sigma.graphToViewport({ x: 0, y: 0 });
		const camera = this.sigma.getCamera().getState();
		const { width, height } = this.sigma.getDimensions();
		this.geometryFrame = [
			this.geometryRevision,
			origin.x,
			origin.y,
			camera.ratio,
			camera.angle,
			this.sigma.getGraphToViewportRatio(),
			this.getRenderedLabelSize(1),
			width,
			height,
		].join('|');
	}
	private readonly hitGrid = new Map<string, HitSegment[]>();
	private flowRouteIndexGraph?: RuntimeGraph;
	private flowRouteIndex = new Map<string, FlowRouteCandidate>();
	private edgeVisualIndex?: EdgeVisualIndex;
	private watchedGraph?: RuntimeGraph;
	private readonly onTopologyChange = () => {
		// Flow replaces logical edges with segments on the same graph between
		// the progressive frame and setGraph. Sigma may paint before setGraph.
		if (!this.edgeVisualIndex && !this.flowRouteIndexGraph) return;
		this.refreshRoutingIndex();
		this.routeCache.clear();
		this.geometryFrame = undefined;
		this.indexedRoutes = undefined;
		this.hitGrid.clear();
	};
	private hoveredEdgeId?: string;
	private animationFrame?: number;
	private initialPaintPending = true;
	private readonly updateBound = () => this.update();

	private readonly drawEdgeLabel: ReturnType<typeof createEdgeLabelDrawer>;

	constructor(
		private readonly sigma: Sigma<
			RuntimeNodeAttributes,
			RuntimeEdgeAttributes
		>,
		private readonly getGraph: () => RuntimeGraph,
		private readonly getState: () => ParallelEdgeLayerState,
		getLabelOpacity: () => number,
		textWidthCache: CanvasTextWidthCache,
		getLabelMaxWidth: () => number = () => 0,
		private readonly getRenderedLabelSize: (size: number) => number = (
			size,
		) => size,
		private readonly getLayoutRoutes?: () =>
			ReadonlyMap<string, PlanarEdgeRoute> | undefined,
	) {
		this.drawEdgeLabel = createEdgeLabelDrawer(
			getRenderedLabelSize,
			getLabelOpacity,
			textWidthCache,
			getLabelMaxWidth,
		);
		sigma.createCanvasContext(LAYER_ID, {
			style: { pointerEvents: 'none' },
		});
		const canvases = sigma.getCanvases();
		const canvas = canvases[LAYER_ID];
		if (!canvas) {
			throw new Error('Sigma parallel edge layer was not created.');
		}
		const edges = canvases.edges;
		if (edges?.parentElement) {
			edges.parentElement.insertBefore(canvas, edges.nextSibling);
		}
		const context = canvas.getContext('2d');
		if (!context) {
			throw new Error('Sigma parallel edge canvas is unavailable.');
		}
		this.canvas = canvas;
		this.context = context;
		this.syncCanvasSize();
		sigma.on('afterRender', this.updateBound);
		const container = sigma.getContainer();
		container.addEventListener('pointermove', this.handlePointerMove);
		container.addEventListener('pointerleave', this.handlePointerLeave);
		const path = getLayoutRoutes?.()?.values().next().value?.parallelPath;
		if (path && path.kind !== 'curve') {
			// Sigma queues its first fitted projection later in this same turn.
			// Let afterRender paint and cancel our fallback before it scans
			// the temporary projection. Both callbacks still target this frame.
			queueMicrotask(() => {
				if (this.initialPaintPending) this.scheduleUpdate();
			});
		} else this.scheduleUpdate();
	}

	invalidate(): void {
		this.resetCrossings();
		this.geometryFrame = undefined;
		this.indexedRoutes = undefined;
		this.hitGrid.clear();
		this.routeCache.clear();
		this.flowRouteIndexGraph = undefined;
		this.flowRouteIndex.clear();
		this.edgeVisualIndex = undefined;
		this.scheduleUpdate();
	}

	refreshRoutingIndex(): void {
		this.resetCrossings();
		this.edgeVisualIndex = undefined;
		this.flowRouteIndexGraph = undefined;
		this.flowRouteIndex.clear();
	}

	getEdgeAtViewportPosition(position: ViewportPoint): string | undefined {
		if (!this.indexedRoutes?.length) return;
		const x = Math.floor(position.x / HIT_CELL_SIZE);
		const y = Math.floor(position.y / HIT_CELL_SIZE);
		const key = `${x}:${y}`;
		let candidates = this.hitGrid.get(key);
		if (!candidates) {
			// A drag changes the projection between pointer events. Only
			// populate the cell under the pointer, and reuse even empty cells.
			const { width, height } = this.sigma.getDimensions();
			const left = x * HIT_CELL_SIZE;
			const top = y * HIT_CELL_SIZE;
			if (!(left >= 0 && left <= width && top >= 0 && top <= height))
				return;
			const cell = {
				left,
				top,
				right: left + HIT_CELL_SIZE,
				bottom: top + HIT_CELL_SIZE,
			};
			candidates = [];
			for (const route of this.indexedRoutes)
				this.indexRoute(route, cell, candidates);
			this.hitGrid.set(key, candidates);
		}
		let nearest: { id: string; distance: number } | undefined;
		for (const candidate of candidates) {
			const distance = distanceToSegment(
				position,
				candidate.start,
				candidate.end,
			);
			const tolerance = candidate.visible.metrics.hitWidth / 2;
			if (
				distance > tolerance ||
				(nearest && distance >= nearest.distance)
			) {
				continue;
			}
			nearest = { id: candidate.visible.visual.edgeId, distance };
		}
		return nearest?.id;
	}

	update(): void {
		this.initialPaintPending = false;
		this.cancelScheduledUpdate();
		this.syncCanvasSize();
		const { width, height } = this.sigma.getDimensions();
		this.context.clearRect(0, 0, width, height);

		const state = this.getState();
		const hoveredEdgeId = this.hoveredEdgeId ?? state.hoveredEdgeId;
		const graph = this.getGraph();
		const edgeIndex = this.getEdgeVisualIndex(graph);
		if (
			edgeIndex.canvasEdgeIds.some((id) =>
				graph.getEdgeAttribute(id, 'flowTextBoxEdge'),
			)
		)
			this.syncGeometryFrame(graph);
		const hasFocus =
			state.activeHoverNodeId || state.selectedEdgeId || hoveredEdgeId;
		const focusBackground = hasFocus
			? this.readLabelStyle().background
			: undefined;
		const visuals = [
			...collectParallelEdgeVisuals(graph, edgeIndex.canvasEdgeIds),
			...collectNativeFocusEdgeVisuals(
				graph,
				state,
				hoveredEdgeId,
				edgeIndex,
			),
		];
		if (!visuals.length) {
			this.hitGrid.clear();
			this.indexedRoutes = undefined;
			this.canvas.hidden = !this.drawCrossings(state, []);
			return;
		}
		const buckets: VisibleRoute[][] = [[], [], [], []];
		const frameMetrics = new Map<string, EdgeVisualMetrics>();
		const metricOptions = {
			scaleSize: (size) => this.sigma.scaleSize(size),
			minEdgeThickness: this.sigma.getSetting('minEdgeThickness'),
		} satisfies EdgeVisualMetricsOptions;
		const cameraRatio = this.sigma.getCamera().getState().ratio;
		// Keep metrics local to this frame so zoom, DPI and settings stay live.
		const metricsFor = (
			attributes: RuntimeEdgeAttributes,
			emphasis = 0,
		) => {
			const { size, arrowSize, arrowStyle, lineStyle } = attributes;
			const key = `${size}|${arrowSize}|${arrowStyle}|${lineStyle}|${emphasis}`;
			let metrics = frameMetrics.get(key);
			if (!metrics) {
				metrics = resolveEdgeVisualMetrics({
					...metricOptions,
					edgeSize: size + emphasis * cameraRatio,
					arrowEdgeSize: size,
					arrowSize,
					arrowStyle,
					lineStyle,
				});
				frameMetrics.set(key, metrics);
			}
			return metrics;
		};
		for (const visual of visuals) {
			if (
				state.flowShortcuts &&
				isHiddenFlowShortcut(
					state.flowShortcuts,
					visual.edgeId,
					visual.source,
					visual.target,
					visual.attributes.mergedReverse,
				)
			)
				continue;
			const base =
				visual.kind === 'canvas'
					? metricsFor(visual.attributes)
					: undefined;
			const cached =
				visual.kind === 'canvas'
					? this.getRoute(visual, base!, state)
					: this.getNativeRoute(visual);
			if (
				!cached ||
				!intersectsViewport(cached.route.bounds, width, height)
			) {
				continue;
			}
			const priority = !hasFocus
				? 0
				: getEdgeFocusPriority(
						getEdgeFocusDescriptor(visual),
						state,
						hoveredEdgeId,
					);
			buckets[priority]!.push({
				visual,
				route: cached.route,
				path: cached.path,
				metrics:
					priority === 0 && base
						? base
						: metricsFor(visual.attributes, Math.min(priority, 2)),
			});
		}
		// Preserve draw order for ties in pointer hit testing.
		const pickable: VisibleRoute[] = [];
		if (!state.forceMotionActive) {
			for (const bucket of buckets) {
				for (const item of bucket) {
					if (item.visual.kind === 'canvas') pickable.push(item);
				}
			}
		}
		if (
			!this.indexedRoutes ||
			this.indexedRoutes.length !== pickable.length ||
			pickable.some(
				(item, i) =>
					item.route !== this.indexedRoutes![i]?.route ||
					item.metrics.hitWidth !==
						this.indexedRoutes![i]?.metrics.hitWidth,
			)
		) {
			this.hitGrid.clear();
			this.indexedRoutes = pickable;
		}
		const hasGaps = this.drawVisibleRoutes(
			buckets,
			state,
			hoveredEdgeId,
			focusBackground,
		);
		this.canvas.hidden =
			!hasGaps && buckets.every((bucket) => bucket.length === 0);
	}

	kill(): void {
		this.initialPaintPending = false;
		this.resetCrossings();
		this.watchGraph(undefined);
		this.geometryNodes.clear();
		this.geometryGraph = undefined;
		this.indexedRoutes = undefined;
		this.cancelScheduledUpdate();
		this.sigma.off('afterRender', this.updateBound);
		const container = this.sigma.getContainer();
		container.removeEventListener('pointermove', this.handlePointerMove);
		container.removeEventListener('pointerleave', this.handlePointerLeave);
		this.routeCache.clear();
		this.flowRouteIndexGraph = undefined;
		this.flowRouteIndex.clear();
		this.edgeVisualIndex = undefined;
		this.hitGrid.clear();
		this.sigma.killLayer(LAYER_ID);
	}

	private getRoute(
		visual: ParallelEdgeVisual,
		metrics: EdgeVisualMetrics,
		state = this.getState(),
	): CachedRoute | undefined {
		const graph = this.getGraph();
		if (!graph.hasNode(visual.source) || !graph.hasNode(visual.target)) {
			return undefined;
		}
		const fastSignature =
			visual.attributes.flowTextBoxEdge && this.geometryFrame
				? [
						this.geometryFrame,
						metrics.laneStep,
						visual.attributes.parallelLane,
						visual.attributes.parallelCount,
						state.parallelEdgeStyle,
					].join('|')
				: undefined;
		const cacheKey = `canvas:${visual.edgeId}`;
		const existing = this.routeCache.get(cacheKey);
		const sourceAttributes = graph.getNodeAttributes(visual.source);
		const targetAttributes = graph.getNodeAttributes(visual.target);
		if (sourceAttributes.hidden || targetAttributes.hidden) {
			return undefined;
		}
		if (fastSignature && existing?.fastSignature === fastSignature)
			return existing;
		const source = this.sigma.graphToViewport(sourceAttributes);
		const target = this.sigma.graphToViewport(targetAttributes);
		const sizeScaler = this.sigma as unknown as {
			scaleSize(size?: number): number;
		};
		const sourceRadius = Math.max(
			0,
			sourceAttributes.flowTextBox
				? 0
				: sizeScaler.scaleSize(
						this.sigma.getNodeDisplayData?.(visual.source)?.size ??
							sourceAttributes.size,
					),
		);
		const targetRadius = Math.max(
			0,
			targetAttributes.flowTextBox
				? 0
				: sizeScaler.scaleSize(
						this.sigma.getNodeDisplayData?.(visual.target)?.size ??
							targetAttributes.size,
					),
		);
		const laneOffset =
			getCanonicalParallelLane(visual.attributes) * metrics.laneStep;
		const flowRoute = readLogicalFlowRoute(
			graph,
			visual,
			this.getFlowRouteIndex(graph),
		);
		const axis = this.readRouteAxis(
			visual,
			source,
			target,
			flowRoute?.direction,
		);
		const layoutPath = this.getLayoutRoutes?.()?.get(visual.edgeId);
		const textRoute =
			visual.attributes.flowTextBoxEdge &&
			(layoutPath || visual.attributes.logicalEdgeId)
				? this.getNativeRoute({
						...visual,
						kind: 'native',
						segments: visual.runtimeEdgeIds.map(
							(runtimeEdgeId) => ({
								runtimeEdgeId,
								source: graph.source(runtimeEdgeId),
								target: graph.target(runtimeEdgeId),
								attributes:
									graph.getEdgeAttributes(runtimeEdgeId),
								directed: graph.isDirected(runtimeEdgeId),
							}),
						),
					})
				: undefined;
		// Compare coordinates directly. Formatting every bend as text is
		// expensive when the camera changes every frame.
		const signature: unknown[] = [
			textRoute?.signature,
			state.parallelEdgeStyle ?? 'straight',
			sourceAttributes.flowTextBox?.width,
			sourceAttributes.flowTextBox?.height,
			targetAttributes.flowTextBox?.width,
			targetAttributes.flowTextBox?.height,
			visual.attributes.flowTextBoxEdge
				? this.getRenderedLabelSize(1)
				: this.sigma.scaleSize(1),
			source.x,
			source.y,
			target.x,
			target.y,
			sourceRadius,
			targetRadius,
			axis.x,
			axis.y,
			laneOffset,
			flowRoute?.kind ?? '',
			flowRoute?.direction ?? '',
		];
		if (flowRoute)
			for (const point of flowRoute.route)
				signature.push(point.x, point.y);
		if (
			existing &&
			existing.signature.length === signature.length &&
			signature.every((value, i) => value === existing.signature[i])
		) {
			existing.fastSignature = fastSignature;
			return existing;
		}
		let route = flowRoute
			? createParallelCanvasRouteFromPolyline(
					flowRoute.route.map((point) =>
						this.sigma.graphToViewport(point),
					),
					source,
					target,
					sourceRadius,
					targetRadius,
					laneOffset,
					axis,
					flowRoute.kind,
				)
			: state.parallelEdgeStyle === 'curve'
				? createParallelCurveRoute(
						source,
						target,
						sourceRadius,
						targetRadius,
						parallelCurveOffset(
							visual.attributes,
							this.sigma.scaleSize(1),
						),
					)
				: createParallelCanvasRoute(
						source,
						target,
						sourceRadius,
						targetRadius,
						laneOffset,
						axis,
					);
		if (sourceAttributes.flowTextBox && targetAttributes.flowTextBox) {
			if (layoutPath || visual.attributes.logicalEdgeId)
				route = textRoute?.route;
			if (!route && visual.source === visual.target) {
				const scale = this.getRenderedLabelSize(1);
				const gap = 24 + Math.abs(laneOffset);
				const top =
					source.y -
					(sourceAttributes.flowTextBox.height * scale) / 2 -
					gap;
				const right =
					source.x +
					(sourceAttributes.flowTextBox.width * scale) / 2 +
					gap;
				route = {
					points: [
						source,
						{ x: source.x, y: top },
						{ x: right, y: top },
						{ x: right, y: source.y },
						target,
					],
					arrowDirection: { x: -1, y: 0 },
					bounds: { left: source.x, right, top, bottom: source.y },
				};
			}
			if (route) {
				const points = clipFlowTextBoxRoute(
					route.points,
					source,
					target,
					sourceAttributes.flowTextBox,
					targetAttributes.flowTextBox,
					this.getRenderedLabelSize(1),
				);
				if (points.length < 2) return undefined;
				const tip = points.at(-1)!,
					previous = points.at(-2)!;
				route = {
					...route,
					control: undefined,
					points,
					arrowTip: tip,
					arrowDirection:
						normalizeVector({
							x: tip.x - previous.x,
							y: tip.y - previous.y,
						}) ?? route.arrowDirection,
				};
			}
		}
		if (!route) {
			return undefined;
		}
		const cached: CachedRoute = {
			fastSignature,
			signature,
			route,
			path: createPath(route),
		};
		this.routeCache.set(cacheKey, cached);
		return cached;
	}

	private getNativeRoute(visual: NativeEdgeVisual): CachedRoute | undefined {
		const graph = this.getGraph();
		if (!graph.hasNode(visual.source) || !graph.hasNode(visual.target)) {
			return undefined;
		}
		const sourceAttributes = graph.getNodeAttributes(visual.source);
		const targetAttributes = graph.getNodeAttributes(visual.target);
		if (sourceAttributes.hidden || targetAttributes.hidden) {
			return undefined;
		}
		const source = this.sigma.graphToViewport(sourceAttributes);
		const target = this.sigma.graphToViewport(targetAttributes);
		const sizeScaler = this.sigma as unknown as {
			scaleSize(size?: number): number;
		};
		const sourceRadius = Math.max(
			0,
			sourceAttributes.flowTextBox
				? 0
				: sizeScaler.scaleSize(
						this.sigma.getNodeDisplayData?.(visual.source)?.size ??
							sourceAttributes.size,
					),
		);
		const targetRadius = Math.max(
			0,
			targetAttributes.flowTextBox
				? 0
				: sizeScaler.scaleSize(
						this.sigma.getNodeDisplayData?.(visual.target)?.size ??
							targetAttributes.size,
					),
		);
		const layout = this.getLayoutRoutes?.()?.get(visual.edgeId);
		if (layout) {
			const key = 'native:' + visual.edgeId;
			const signature = [
				source.x,
				source.y,
				target.x,
				target.y,
				sourceRadius,
				targetRadius,
				this.sigma.getGraphToViewportRatio(),
				this.sigma.getCamera().getState().angle,
			].join('|');
			const cached = this.routeCache.get(key);
			if (cached?.signature === signature) return cached;
			const vertices = [source];
			for (let i = 0; i < layout.commands.length - 1; i++) {
				vertices.push(
					this.sigma.graphToViewport(layout.commands[i]!.to),
				);
			}
			vertices.push(target);
			const points = clipContinuousRouteEndpoints(
				vertices,
				source,
				target,
				sourceRadius,
				targetRadius,
			);
			if (points.length < 2) return;
			const index = layout.arrowSegment ?? vertices.length - 2;
			const start = vertices[index]!,
				end = vertices[index + 1]!;
			const route: ParallelCanvasRoute = {
				points,
				arrowTip: index === vertices.length - 2 ? points.at(-1) : end,
				arrowDirection: normalize({
					x: end.x - start.x,
					y: end.y - start.y,
				}),
				bounds: boundsOf(points),
			};
			const result = { signature, route, path: createPath(route) };
			this.routeCache.set(key, result);
			return result;
		}
		const viewportPointByNode = new Map<string, ViewportPoint>();
		const readNodePoint = (nodeId: string): ViewportPoint | undefined => {
			const cached = viewportPointByNode.get(nodeId);
			if (cached) return cached;
			if (!graph.hasNode(nodeId)) return undefined;
			const point = this.sigma.graphToViewport(
				graph.getNodeAttributes(nodeId),
			);
			viewportPointByNode.set(nodeId, point);
			return point;
		};
		// Check geometry before ordering, clipping, and constructing the hover path.
		// Appearance changes reuse it; node motion, zoom and arrow changes do not.
		const signatureParts: unknown[] = [
			'native',
			visual.edgeId,
			visual.source,
			visual.target,
			source.x,
			source.y,
			target.x,
			target.y,
			sourceRadius,
			targetRadius,
		];
		for (const segment of visual.segments) {
			const start = readNodePoint(segment.source);
			const end = readNodePoint(segment.target);
			if (!start || !end) {
				return this.getDirectNativeRoute(
					visual,
					source,
					target,
					sourceRadius,
					targetRadius,
				);
			}
			signatureParts.push(
				segment.runtimeEdgeId,
				segment.source,
				segment.target,
				start.x,
				start.y,
				end.x,
				end.y,
				segment.directed,
				segment.attributes.flowArrowSegment,
				isArrowEdgeType(segment.attributes.type),
			);
		}
		const signature = JSON.stringify(signatureParts);
		const cacheKey = `native:${visual.edgeId}`;
		const existing = this.routeCache.get(cacheKey);
		if (existing?.signature === signature) return existing;
		const orderedDescriptors = orderNativeEdgeSegments(
			visual.segments,
			visual.source,
			visual.target,
		);
		const segmentById = new Map(
			visual.segments.map((segment) => [segment.runtimeEdgeId, segment]),
		);
		const orderedSegments = orderedDescriptors
			.map((descriptor) => {
				const segment = segmentById.get(descriptor.runtimeEdgeId);
				return segment
					? { segment, reversed: descriptor.reversed }
					: undefined;
			})
			.filter(
				(
					entry,
				): entry is {
					segment: NativeEdgeSegment;
					reversed: boolean;
				} => Boolean(entry),
			);
		const firstOrdered = orderedSegments[0];
		const lastOrdered = orderedSegments.at(-1);
		const firstStart = firstOrdered
			? firstOrdered.reversed
				? firstOrdered.segment.target
				: firstOrdered.segment.source
			: undefined;
		const lastEnd = lastOrdered
			? lastOrdered.reversed
				? lastOrdered.segment.source
				: lastOrdered.segment.target
			: undefined;
		const completeRoute =
			orderedSegments.length === visual.segments.length &&
			firstStart === visual.source &&
			lastEnd === visual.target;
		if (!completeRoute) {
			return this.getDirectNativeRoute(
				visual,
				source,
				target,
				sourceRadius,
				targetRadius,
			);
		}
		const rawPoints: ViewportPoint[] = [];
		for (const { segment, reversed } of orderedSegments) {
			const startNode = reversed ? segment.target : segment.source;
			const endNode = reversed ? segment.source : segment.target;
			const start = readNodePoint(startNode);
			const end = readNodePoint(endNode);
			if (!start || !end) {
				return this.getDirectNativeRoute(
					visual,
					source,
					target,
					sourceRadius,
					targetRadius,
				);
			}
			if (rawPoints.length === 0) rawPoints.push(start);
			else if (!sameViewportPoint(rawPoints.at(-1)!, start)) {
				rawPoints.push(start);
			}
			rawPoints.push(end);
		}
		const routePoints = clipContinuousRouteEndpoints(
			rawPoints,
			source,
			target,
			sourceRadius,
			targetRadius,
		);
		if (routePoints.length < 2) {
			return undefined;
		}
		const arrowSegment = [...orderedSegments]
			.reverse()
			.find(
				({ segment }) =>
					segment.directed &&
					(segment.attributes.flowArrowSegment === true ||
						isArrowEdgeType(segment.attributes.type)),
			);
		const finalPoint = routePoints.at(-1);
		const finalPrevious = routePoints.at(-2);
		const finalDirection =
			finalPoint && finalPrevious
				? normalizeVector({
						x: finalPoint.x - finalPrevious.x,
						y: finalPoint.y - finalPrevious.y,
					})
				: undefined;
		let arrowTip = finalPoint;
		let arrowDirection =
			finalDirection ??
			normalize({
				x: target.x - source.x,
				y: target.y - source.y,
			});
		if (arrowSegment) {
			const { segment, reversed } = arrowSegment;
			const startNode = reversed ? segment.target : segment.source;
			const endNode = reversed ? segment.source : segment.target;
			const arrowStart = readNodePoint(startNode);
			const arrowEnd = readNodePoint(endNode);
			const direction =
				arrowStart && arrowEnd
					? normalizeVector({
							x: arrowEnd.x - arrowStart.x,
							y: arrowEnd.y - arrowStart.y,
						})
					: undefined;
			if (direction) arrowDirection = direction;
			if (endNode === visual.target) arrowTip = routePoints.at(-1);
			else arrowTip = arrowEnd ?? arrowTip;
		}
		const route: ParallelCanvasRoute = {
			points: routePoints,
			arrowDirection,
			arrowTip,
			bounds: boundsOf(routePoints),
		};
		const cached: CachedRoute = {
			signature,
			route,
			path: createPath(route),
		};
		this.routeCache.set(cacheKey, cached);
		return cached;
	}

	private getDirectNativeRoute(
		visual: NativeEdgeVisual,
		source: ViewportPoint,
		target: ViewportPoint,
		sourceRadius: number,
		targetRadius: number,
	): CachedRoute | undefined {
		const signature = [
			'native-fallback',
			visual.edgeId,
			source.x,
			source.y,
			target.x,
			target.y,
			sourceRadius,
			targetRadius,
		].join('|');
		const cacheKey = `native:${visual.edgeId}`;
		const existing = this.routeCache.get(cacheKey);
		if (existing?.signature === signature) return existing;
		const route = createParallelCanvasRoute(
			source,
			target,
			sourceRadius,
			targetRadius,
			0,
			{ x: target.x - source.x, y: target.y - source.y },
		);
		if (!route) return undefined;
		const cached: CachedRoute = {
			signature,
			route,
			path: createPath(route),
		};
		this.routeCache.set(cacheKey, cached);
		return cached;
	}

	private getFlowRouteIndex(
		graph: RuntimeGraph,
	): ReadonlyMap<string, FlowRouteCandidate> {
		if (this.flowRouteIndexGraph === graph) {
			return this.flowRouteIndex;
		}
		this.flowRouteIndexGraph = graph;
		this.flowRouteIndex = collectFlowRouteIndex(
			graph,
			this.getLayoutRoutes?.(),
		);
		return this.flowRouteIndex;
	}

	private watchGraph(graph: RuntimeGraph | undefined): void {
		if (this.watchedGraph === graph) return;
		for (const event of EDGE_MUTATIONS) {
			this.watchedGraph?.off(event, this.onTopologyChange);
			graph?.on(event, this.onTopologyChange);
		}
		this.watchedGraph = graph;
	}

	private getEdgeVisualIndex(graph: RuntimeGraph): EdgeVisualIndex {
		this.watchGraph(graph);
		if (this.edgeVisualIndex?.graph === graph) {
			return this.edgeVisualIndex;
		}
		this.edgeVisualIndex = createEdgeVisualIndex(graph);
		return this.edgeVisualIndex;
	}

	private readRouteAxis(
		visual: ParallelEdgeVisual,
		source: ViewportPoint,
		target: ViewportPoint,
		flowDirection?: FlowDirection,
	): ViewportPoint {
		const graph = this.getGraph();
		const direct = { x: target.x - source.x, y: target.y - source.y };
		if (flowDirection) {
			// The layout direction is authoritative for every Flow edge, including
			// undirected links that have no native arrow segment to infer an axis
			// from. This keeps RL/LR lanes on the side ports instead of falling back
			// to a diagonal node-to-node vector.
			return snapToFlowAxis(flowDirection, direct);
		}
		const arrowSegment = visual.runtimeEdgeIds.find(
			(edgeId) =>
				graph.hasEdge(edgeId) &&
				graph.getEdgeAttribute(edgeId, 'flowArrowSegment') === true,
		);
		if (arrowSegment) {
			const segmentSource = graph.getNodeAttributes(
				graph.source(arrowSegment),
			);
			const segmentTarget = graph.getNodeAttributes(
				graph.target(arrowSegment),
			);
			const first = this.sigma.graphToViewport(segmentSource);
			const second = this.sigma.graphToViewport(segmentTarget);
			return snapToPrimaryAxis(
				{ x: second.x - first.x, y: second.y - first.y },
				{ x: target.x - source.x, y: target.y - source.y },
			);
		}
		return visual.attributes.logicalEdgeId
			? snapToPrimaryAxis(direct, direct)
			: normalize(direct);
	}

	private resetCrossings(): void {
		if (this.crossingTimer !== undefined) {
			this.canvas.ownerDocument.defaultView?.clearTimeout(
				this.crossingTimer,
			);
			this.crossingTimer = undefined;
		}
		this.crossingCamera = undefined;
		this.crossingFrame = undefined;
	}

	// Wheel and pan frames should only draw the paths. Wait for the last
	// camera change before finding crossings in the new pixel geometry.
	private waitForCamera(camera: string): boolean {
		const moved =
			this.crossingCamera !== undefined && this.crossingCamera !== camera;
		this.crossingCamera = camera;
		if (moved) {
			const view = this.canvas.ownerDocument.defaultView;
			if (!view) return false;
			view.clearTimeout(this.crossingTimer);
			this.crossingTimer = view.setTimeout(() => {
				this.crossingTimer = undefined;
				this.scheduleUpdate();
			}, CROSSING_SETTLE_MS);
		}
		return this.crossingTimer !== undefined;
	}

	private drawCrossings(
		state: ParallelEdgeLayerState,
		buckets: readonly VisibleRoute[][],
	): boolean {
		const routes = this.getLayoutRoutes?.();
		if (
			!routes ||
			routes.size < 2 ||
			!state.background ||
			state.background === 'transparent'
		)
			return false;
		const first = routes.values().next().value?.parallelPath;
		if (!first || first.kind === 'curve') return false;
		const camera = this.sigma.getCamera().getState();
		if (
			camera.angle ||
			this.waitForCamera([camera.ratio, camera.x, camera.y].join('|'))
		)
			return false;
		const vertical = first.direction === 'TD' || first.direction === 'DT';
		const { width, height } = this.sigma.getDimensions();
		// Fitting a routed scene can replace Sigma's normalization bounds
		// without moving the camera. Key the actual projection in that case.
		const scale = this.sigma.getGraphToViewportRatio();
		const origin = this.sigma.graphToViewport({ x: 0, y: 0 });
		const min = this.sigma.getSetting('minEdgeThickness');
		const key = [
			camera.ratio,
			origin.x,
			origin.y,
			scale,
			width,
			height,
			min,
			this.geometryFrame,
		].join('|');
		const shortcuts = state.flowShortcuts?.ids;
		const old = this.crossingFrame;
		if (
			!old ||
			old.routes !== routes ||
			old.key !== key ||
			old.shortcuts !== shortcuts
		) {
			const crossings = new FlowCrossings(vertical, width, height);
			const graph = this.getGraph();
			// Native paths use the exact layout samples. Canvas-owned paths
			// have an additional pixel offset, so read those after projection.
			for (const [id, line] of routes) {
				if (shortcuts?.has(id) || !graph.hasEdge(id)) continue;
				const attrs = graph.getEdgeAttributes(id);
				if (
					attrs.hidden ||
					attrs.opacity === 0 ||
					attrs.lineStyle !== 'solid' ||
					isCanvasParallelEdge(attrs, [line.source, line.target])
				)
					continue;
				const thickness = Math.max(
					min,
					this.sigma.scaleSize(attrs.size),
				);
				let x = origin.x + line.start.x * scale,
					y = origin.y - line.start.y * scale;
				for (const { to } of line.commands) {
					const x2 = origin.x + to.x * scale,
						y2 = origin.y - to.y * scale;
					crossings.add(line, x, y, x2, y2, thickness);
					x = x2;
					y = y2;
				}
			}
			for (const bucket of buckets)
				for (const { visual, route } of bucket) {
					if (
						visual.kind !== 'canvas' ||
						visual.attributes.lineStyle !== 'solid' ||
						visual.attributes.opacity === 0 ||
						shortcuts?.has(visual.edgeId)
					)
						continue;
					const line = routes.get(visual.edgeId);
					if (!line) continue;
					const thickness = Math.max(
						min,
						this.sigma.scaleSize(visual.attributes.size),
					);
					for (let i = 1; i < route.points.length; i++) {
						const a = route.points[i - 1]!,
							b = route.points[i]!;
						crossings.add(line, a.x, a.y, b.x, b.y, thickness);
					}
				}
			this.crossingFrame = {
				key,
				routes,
				shortcuts,
				gaps: crossings.finish(),
			};
		}
		const gaps = this.crossingFrame!.gaps;
		paintFlowGaps(this.context, gaps, vertical, state.background);
		return gaps.length > 0;
	}

	private drawVisibleRoutes(
		buckets: readonly VisibleRoute[][],
		state: ParallelEdgeLayerState,
		hoveredEdgeId?: string,
		focusBackground?: string,
	): boolean {
		let hasGaps = false;
		for (const [priority, bucket] of buckets.entries()) {
			if (focusBackground && priority > 0) {
				for (const visible of bucket) {
					const opacity = Math.max(
						0,
						Math.min(1, visible.visual.attributes.opacity ?? 1),
					);
					this.drawFocusShield(visible, opacity, focusBackground);
				}
			}
			for (const visible of bucket) {
				this.drawActualRoute(
					visible,
					visible.visual.kind === 'canvas',
					state,
					hoveredEdgeId,
				);
			}
			// Emphasized relationships are deliberately drawn uninterrupted.
			if (priority === 0) hasGaps = this.drawCrossings(state, buckets);
		}
		return hasGaps;
	}

	private drawActualRoute(
		visible: VisibleRoute,
		drawLabel: boolean,
		state: ParallelEdgeLayerState,
		hoveredEdgeId?: string,
	): void {
		const { visual } = visible;
		const attributes = visual.attributes;
		const descriptor = getEdgeFocusDescriptor(visual);
		const selected = edgeMatchesId(descriptor, state.selectedEdgeId);
		const connectedToHover =
			(state.localHover === false && !state.pinnedNodeId) ||
			selected ||
			isEdgeHoverActive(descriptor, state, hoveredEdgeId) ||
			!state.activeHoverNodeId ||
			isEdgeConnectedToNode(descriptor, state.activeHoverNodeId);
		const opacity = Math.max(0, Math.min(1, attributes.opacity ?? 1));

		this.context.save();
		this.context.globalAlpha = connectedToHover ? opacity : opacity * 0.18;
		this.context.strokeStyle = connectedToHover
			? selected
				? state.selectedEdgeColor
				: attributes.color
			: state.mutedEdgeColor;
		this.context.lineWidth = visible.metrics.lineWidth;
		this.context.lineCap = 'round';
		this.context.lineJoin = 'round';
		this.context.setLineDash(visible.metrics.dashPattern);
		this.strokeRoute(visible);
		this.context.setLineDash([]);
		if (visual.directed) {
			this.drawArrow(visible);
			if (attributes.mergedReverse && attributes.relation === 'related')
				this.drawArrow(visible, true);
		}
		if (drawLabel && attributes.label) {
			this.drawLabel(visible);
		}
		this.context.restore();
	}

	private strokeRoute(visible: VisibleRoute): void {
		if (visible.path) {
			this.context.stroke(visible.path);
		} else {
			this.context.beginPath();
			traceRoute(this.context, visible.route);
			this.context.stroke();
		}
	}

	private drawFocusShield(
		visible: VisibleRoute,
		opacity: number,
		background: string,
	): void {
		this.context.save();
		this.context.globalAlpha = opacity;
		this.context.strokeStyle = background;
		this.context.lineWidth =
			visible.metrics.lineWidth + FOCUS_EDGE_CLEARANCE_PX * 2;
		this.context.lineCap = 'round';
		this.context.lineJoin = 'round';
		this.context.setLineDash([]);
		this.strokeRoute(visible);
		this.context.restore();
	}

	private drawArrow(visible: VisibleRoute, reverse = false): void {
		const { attributes } = visible.visual;
		const points = visible.route.points;
		const tip = reverse
			? points[0]
			: (visible.route.arrowTip ?? points.at(-1));
		if (!tip) return;
		const direction =
			reverse && points[1]
				? normalizeVector({
						x: tip.x - (visible.route.control ?? points[1]).x,
						y: tip.y - (visible.route.control ?? points[1]).y,
					})
				: visible.route.arrowDirection;
		if (!direction) return;
		const normal = { x: -direction.y, y: direction.x };
		const length = visible.metrics.arrowLength;
		const halfWidth = visible.metrics.arrowHalfWidth;
		const base = {
			x: tip.x - direction.x * length,
			y: tip.y - direction.y * length,
		};
		const left = {
			x: base.x + normal.x * halfWidth,
			y: base.y + normal.y * halfWidth,
		};
		const right = {
			x: base.x - normal.x * halfWidth,
			y: base.y - normal.y * halfWidth,
		};
		this.context.beginPath();
		this.context.moveTo(left.x, left.y);
		this.context.lineTo(tip.x, tip.y);
		this.context.lineTo(right.x, right.y);
		if (attributes.arrowStyle === 'chevron') {
			this.drawChevronArrow(tip, left, right);
			return;
		}
		this.context.closePath();
		this.context.fillStyle = this.context.strokeStyle;
		this.context.fill();
	}

	private drawChevronArrow(
		tip: ViewportPoint,
		left: ViewportPoint,
		right: ViewportPoint,
	): void {
		const leftBaseInner = interpolateViewport(
			left,
			right,
			EDGE_CHEVRON_WING_RATIO,
		);
		const leftTipInner = interpolateViewport(
			tip,
			right,
			EDGE_CHEVRON_WING_RATIO,
		);
		const rightBaseInner = interpolateViewport(
			right,
			left,
			EDGE_CHEVRON_WING_RATIO,
		);
		const rightTipInner = interpolateViewport(
			tip,
			left,
			EDGE_CHEVRON_WING_RATIO,
		);
		this.context.fillStyle = this.context.strokeStyle;
		this.context.beginPath();
		this.context.moveTo(tip.x, tip.y);
		this.context.lineTo(left.x, left.y);
		this.context.lineTo(leftBaseInner.x, leftBaseInner.y);
		this.context.lineTo(leftTipInner.x, leftTipInner.y);
		this.context.closePath();
		this.context.fill();
		this.context.beginPath();
		this.context.moveTo(tip.x, tip.y);
		this.context.lineTo(right.x, right.y);
		this.context.lineTo(rightBaseInner.x, rightBaseInner.y);
		this.context.lineTo(rightTipInner.x, rightTipInner.y);
		this.context.closePath();
		this.context.fill();
	}

	private drawLabel(visible: VisibleRoute): void {
		const points = visible.route.points;
		const anchor = getRouteLabelAnchor(points);
		if (!anchor) return;
		const length = points
			.slice(1)
			.reduce(
				(sum, point, i) =>
					sum + distanceBetweenViewport(points[i]!, point),
				0,
			);
		const dx = (Math.cos(anchor.rotation) * length) / 2;
		const dy = (Math.sin(anchor.rotation) * length) / 2;
		const graph = this.getGraph();
		// The shared drawer uses a straight baseline. Center that baseline on the
		// routed arc-length midpoint and align it with the local path tangent.
		this.drawEdgeLabel(
			this.context,
			{
				...visible.visual.attributes,
				size: visible.metrics.nominalLineWidth,
			},
			{
				...graph.getNodeAttributes(visible.visual.source),
				x: anchor.position.x - dx,
				y: anchor.position.y - dy,
				size: 0,
			},
			{
				...graph.getNodeAttributes(visible.visual.target),
				x: anchor.position.x + dx,
				y: anchor.position.y + dy,
				size: 0,
			},
			this.sigma.getSettings(),
		);
	}

	private readLabelStyle(): ParallelEdgeLabelStyle {
		const containerStyle = getComputedStyle(this.sigma.getContainer());
		return {
			background:
				containerStyle
					.getPropertyValue('--background-primary')
					.trim() || '#ffffff',
		};
	}

	private indexRoute(
		visible: VisibleRoute,
		cell: ParallelCanvasRoute['bounds'],
		entries: HitSegment[],
	): void {
		const padding = visible.metrics.hitWidth / 2;
		const { bounds, points } = visible.route;
		if (
			bounds.right + padding < cell.left ||
			bounds.left - padding >= cell.right ||
			bounds.bottom + padding < cell.top ||
			bounds.top - padding >= cell.bottom
		)
			return;
		for (let i = 1; i < points.length; i++) {
			const start = points[i - 1]!,
				end = points[i]!;
			// Match the half-open cell boundaries used by Math.floor.
			if (
				Math.max(start.x, end.x) + padding < cell.left ||
				Math.min(start.x, end.x) - padding >= cell.right ||
				Math.max(start.y, end.y) + padding < cell.top ||
				Math.min(start.y, end.y) - padding >= cell.bottom
			)
				continue;
			entries.push({ visible, start, end });
		}
	}

	private readonly handlePointerMove = (event: PointerEvent): void => {
		const edgeId = this.getEdgeAtViewportPosition(this.readPointer(event));
		if (edgeId === this.hoveredEdgeId) return;
		this.hoveredEdgeId = edgeId;
		this.scheduleUpdate();
	};

	private readonly handlePointerLeave = (): void => {
		if (!this.hoveredEdgeId) return;
		this.hoveredEdgeId = undefined;
		this.scheduleUpdate();
	};

	private readPointer(event: MouseEvent | PointerEvent): ViewportPoint {
		const rect = this.sigma.getContainer().getBoundingClientRect();
		return { x: event.clientX - rect.left, y: event.clientY - rect.top };
	}

	private scheduleUpdate(): void {
		if (this.animationFrame !== undefined) return;
		const view = this.canvas.ownerDocument.defaultView;
		const update = () => {
			this.animationFrame = undefined;
			this.update();
		};
		this.animationFrame = view
			? view.requestAnimationFrame(update)
			: window.requestAnimationFrame(update);
	}

	private cancelScheduledUpdate(): void {
		if (this.animationFrame === undefined) return;
		const view = this.canvas.ownerDocument.defaultView;
		if (view) view.cancelAnimationFrame(this.animationFrame);
		else cancelAnimationFrame(this.animationFrame);
		this.animationFrame = undefined;
	}

	private syncCanvasSize(): void {
		const { width, height } = this.sigma.getDimensions();
		const ratio = this.getPixelRatio();
		const pixelWidth = Math.round(width * ratio);
		const pixelHeight = Math.round(height * ratio);
		if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
		if (this.canvas.height !== pixelHeight)
			this.canvas.height = pixelHeight;
		this.canvas.style.width = `${width}px`;
		this.canvas.style.height = `${height}px`;
		this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
	}

	private getPixelRatio(): number {
		// Must match Sigma exactly: capping DPR makes the browser resample this
		// Canvas layer while native WebGL edges remain at full device resolution.
		const width = this.sigma.getDimensions().width;
		const reference = this.sigma.getCanvases().edges;
		const ratio =
			reference && width > 0
				? reference.width / width
				: (this.canvas.ownerDocument.defaultView?.devicePixelRatio ??
					1);
		return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
	}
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

function normalizeVector(vector: ViewportPoint): ViewportPoint | undefined {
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

function distanceBetweenViewport(
	left: ViewportPoint,
	right: ViewportPoint,
): number {
	return Math.hypot(right.x - left.x, right.y - left.y);
}

/** Orders runtime segments into one logical path and records reversals. */
export function orderNativeEdgeSegments(
	segments: readonly NativeEdgeSegmentDescriptor[],
	source: string,
	target: string,
): OrderedNativeEdgeSegmentDescriptor[] {
	// Layout producers normally insert segments in path order. Avoid building
	// adjacency maps or sorting for this common hover path.
	let cursor = source;
	const inOrder = segments.every((segment, index) => {
		if (segment.source !== cursor) return false;
		cursor = segment.target;
		return cursor !== target || index === segments.length - 1;
	});
	if (inOrder && cursor === target) {
		return segments.map((segment) => ({ ...segment, reversed: false }));
	}
	const outgoing = new Map<string, NativeEdgeSegmentDescriptor[]>();
	const incoming = new Map<string, NativeEdgeSegmentDescriptor[]>();
	// Pop the smallest ID first, preserving deterministic forward-first traversal.
	for (const segment of [...segments]
		.sort((a, b) => a.runtimeEdgeId.localeCompare(b.runtimeEdgeId))
		.reverse()) {
		const forward = outgoing.get(segment.source) ?? [];
		forward.push(segment);
		outgoing.set(segment.source, forward);
		const backward = incoming.get(segment.target) ?? [];
		backward.push(segment);
		incoming.set(segment.target, backward);
	}
	const used = new Set<NativeEdgeSegmentDescriptor>();
	const take = (
		index: Map<string, NativeEdgeSegmentDescriptor[]>,
		node: string,
	) => {
		const candidates = index.get(node);
		while (candidates?.length) {
			const candidate = candidates.pop()!;
			if (!used.has(candidate)) return candidate;
		}
		return undefined;
	};
	const ordered: OrderedNativeEdgeSegmentDescriptor[] = [];
	let current = source;
	while (used.size < segments.length) {
		const forward = take(outgoing, current);
		const selected = forward ?? take(incoming, current);
		if (!selected) break;
		const reversed = !forward;
		used.add(selected);
		ordered.push({ ...selected, reversed });
		current = reversed ? selected.source : selected.target;
		if (current === target) break;
	}
	return ordered;
}

/** Clips only the true logical endpoints; bend points stay in the path. */
function clipContinuousRouteEndpoints(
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

function sameViewportPoint(left: ViewportPoint, right: ViewportPoint): boolean {
	return (
		Math.abs(left.x - right.x) < 0.001 && Math.abs(left.y - right.y) < 0.001
	);
}

function distanceSquared(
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

interface EdgeVisualIndex {
	graph: RuntimeGraph;
	canvasEdgeIds: string[];
	edgeIdsByNode: Map<string, string[]>;
	edgeIdsByLogicalId: Map<string, string[]>;
}

function createEdgeVisualIndex(graph: RuntimeGraph): EdgeVisualIndex {
	const index: EdgeVisualIndex = {
		graph,
		canvasEdgeIds: [],
		edgeIdsByNode: new Map(),
		edgeIdsByLogicalId: new Map(),
	};
	graph.forEachEdge((runtimeEdgeId, attributes, source, target) => {
		const logicalSource = attributes.logicalSource ?? source;
		const logicalTarget = attributes.logicalTarget ?? target;
		appendIndexedEdge(index.edgeIdsByNode, logicalSource, runtimeEdgeId);
		if (logicalTarget !== logicalSource) {
			appendIndexedEdge(
				index.edgeIdsByNode,
				logicalTarget,
				runtimeEdgeId,
			);
		}
		const edgeId = attributes.logicalEdgeId ?? runtimeEdgeId;
		appendIndexedEdge(index.edgeIdsByLogicalId, edgeId, runtimeEdgeId);
		if (edgeId !== runtimeEdgeId) {
			appendIndexedEdge(
				index.edgeIdsByLogicalId,
				runtimeEdgeId,
				runtimeEdgeId,
			);
		}
		if (isCanvasParallelEdge(attributes, [source, target])) {
			index.canvasEdgeIds.push(runtimeEdgeId);
		}
	});
	return index;
}

function appendIndexedEdge(
	index: Map<string, string[]>,
	key: string,
	edgeId: string,
): void {
	const edgeIds = index.get(key) ?? [];
	edgeIds.push(edgeId);
	index.set(key, edgeIds);
}

function collectParallelEdgeVisuals(
	graph: RuntimeGraph,
	runtimeEdgeIds: readonly string[] = graph.edges(),
): ParallelEdgeVisual[] {
	const visuals = new Map<string, ParallelEdgeVisual>();
	for (const runtimeEdgeId of runtimeEdgeIds) {
		if (!graph.hasEdge(runtimeEdgeId)) continue;
		const attributes = graph.getEdgeAttributes(runtimeEdgeId);
		const source = graph.source(runtimeEdgeId);
		const target = graph.target(runtimeEdgeId);
		if (
			attributes.hidden ||
			attributes.mergedInto ||
			!isCanvasParallelEdge(attributes, [source, target])
		) {
			continue;
		}
		const logicalSource = attributes.logicalSource ?? source;
		const logicalTarget = attributes.logicalTarget ?? target;
		const edgeId = attributes.logicalEdgeId ?? runtimeEdgeId;
		const existing = visuals.get(edgeId);
		if (existing) {
			existing.runtimeEdgeIds.push(runtimeEdgeId);
			if (attributes.flowArrowSegment) {
				const label = attributes.label || existing.attributes.label;
				existing.attributes = {
					...attributes,
					label,
					forceLabel: Boolean(label),
				};
			} else if (attributes.label) {
				existing.attributes = {
					...existing.attributes,
					label: attributes.label,
					forceLabel: true,
				};
			}
			continue;
		}
		visuals.set(edgeId, {
			kind: 'canvas',
			edgeId,
			runtimeEdgeIds: [runtimeEdgeId],
			source: logicalSource,
			target: logicalTarget,
			attributes,
			directed: graph.isDirected(runtimeEdgeId),
		});
	}
	return [...visuals.values()];
}

function collectNativeFocusEdgeVisuals(
	graph: RuntimeGraph,
	state: ParallelEdgeLayerState,
	hoveredEdgeId?: string,
	index?: EdgeVisualIndex,
): NativeEdgeVisual[] {
	const visuals = new Map<string, NativeEdgeVisual>();
	for (const runtimeEdgeId of collectNativeFocusEdgeIds(
		state,
		hoveredEdgeId,
		index,
	)) {
		if (!graph.hasEdge(runtimeEdgeId)) continue;
		const attributes = graph.getEdgeAttributes(runtimeEdgeId);
		const source = graph.source(runtimeEdgeId);
		const target = graph.target(runtimeEdgeId);
		if (
			attributes.hidden ||
			isCanvasParallelEdge(attributes, [source, target])
		) {
			continue;
		}
		const edgeId = attributes.logicalEdgeId ?? runtimeEdgeId;
		const logicalSource = attributes.logicalSource ?? source;
		const logicalTarget = attributes.logicalTarget ?? target;
		const segment: NativeEdgeSegment = {
			runtimeEdgeId,
			source,
			target,
			attributes,
			directed: graph.isDirected(runtimeEdgeId),
		};
		const existing = visuals.get(edgeId);
		if (existing) {
			existing.segments.push(segment);
			if (
				isArrowEdgeType(attributes.type) &&
				!isArrowEdgeType(existing.attributes.type)
			) {
				existing.attributes = attributes;
			}
			continue;
		}
		const visual: NativeEdgeVisual = {
			kind: 'native',
			edgeId,
			source: logicalSource,
			target: logicalTarget,
			attributes,
			directed:
				segment.directed &&
				(attributes.flowArrowSegment === true ||
					isArrowEdgeType(attributes.type)),
			segments: [segment],
		};
		visuals.set(edgeId, visual);
	}
	for (const visual of visuals.values()) {
		visual.directed = visual.segments.some(
			(segment) =>
				segment.directed &&
				(segment.attributes.flowArrowSegment === true ||
					isArrowEdgeType(segment.attributes.type)),
		);
	}
	return [...visuals.values()].filter(
		(visual) =>
			getEdgeFocusPriority(
				getEdgeFocusDescriptor(visual),
				state,
				hoveredEdgeId,
			) > 0,
	);
}

function collectNativeFocusEdgeIds(
	state: ParallelEdgeLayerState,
	hoveredEdgeId: string | undefined,
	index?: EdgeVisualIndex,
): Set<string> {
	const candidateIds = new Set<string>();
	if (!index) return candidateIds;
	if (state.activeHoverNodeId) {
		for (const edgeId of index.edgeIdsByNode.get(state.activeHoverNodeId) ??
			[]) {
			candidateIds.add(edgeId);
		}
	}
	for (const edgeId of [state.selectedEdgeId, hoveredEdgeId]) {
		if (!edgeId) continue;
		for (const runtimeEdgeId of index.edgeIdsByLogicalId.get(edgeId) ??
			[]) {
			candidateIds.add(runtimeEdgeId);
		}
	}
	return candidateIds;
}

export interface EdgeFocusDescriptor {
	mergedReverse?: string;
	edgeId: string;
	source: string;
	target: string;
	logicalEdgeId?: string;
	logicalSource?: string;
	logicalTarget?: string;
}

function getEdgeFocusDescriptor(visual: EdgeVisual): EdgeFocusDescriptor {
	return {
		edgeId: visual.edgeId,
		source: visual.source,
		target: visual.target,
		logicalEdgeId: visual.attributes.logicalEdgeId,
		mergedReverse: visual.attributes.mergedReverse,
		logicalSource: visual.attributes.logicalSource,
		logicalTarget: visual.attributes.logicalTarget,
	};
}

export function getEdgeFocusPriority(
	visual: EdgeFocusDescriptor,
	state: Pick<
		ParallelEdgeLayerState,
		'activeHoverNodeId' | 'pinnedNodeId' | 'selectedEdgeId'
	>,
	hoveredEdgeId?: string,
): number {
	if (edgeMatchesId(visual, state.selectedEdgeId)) return 3;
	if (isEdgeHoverActive(visual, state, hoveredEdgeId)) return 2;
	if (isEdgeConnectedToNode(visual, state.activeHoverNodeId)) return 1;
	return 0;
}

function isEdgeHoverActive(
	visual: EdgeFocusDescriptor,
	state: Pick<ParallelEdgeLayerState, 'pinnedNodeId'>,
	hoveredEdgeId?: string,
): boolean {
	return Boolean(
		edgeMatchesId(visual, hoveredEdgeId) &&
		(!state.pinnedNodeId ||
			isEdgeConnectedToNode(visual, state.pinnedNodeId)),
	);
}

function edgeMatchesId(visual: EdgeFocusDescriptor, edgeId?: string): boolean {
	return Boolean(
		edgeId &&
		(visual.edgeId === edgeId ||
			visual.logicalEdgeId === edgeId ||
			visual.mergedReverse === edgeId),
	);
}

function isEdgeConnectedToNode(
	visual: EdgeFocusDescriptor,
	nodeId?: string,
): boolean {
	return Boolean(
		nodeId &&
		(visual.source === nodeId ||
			visual.target === nodeId ||
			visual.logicalSource === nodeId ||
			visual.logicalTarget === nodeId),
	);
}

function isArrowEdgeType(type: string): boolean {
	return type === 'arrow' || type.endsWith('-arrow');
}

interface FlowRouteCandidate {
	logicalEdgeId: string;
	lane: number;
	route: readonly ViewportPoint[];
	kind: FlowRouteKind;
	direction?: FlowDirection;
}

/**
 * Reads the logical route saved by the Flow layout. A parallel group uses the
 * route closest to its center lane so Canvas only adds a small screen-space
 * offset instead of reproducing ELK's per-edge port spacing.
 */
function readLogicalFlowRoute(
	graph: RuntimeGraph,
	visual: ParallelEdgeVisual,
	index: ReadonlyMap<string, FlowRouteCandidate>,
): FlowRouteCandidate | undefined {
	const groupKey = visual.attributes.parallelGroupKey;
	const candidate = index.get(groupKey ?? visual.edgeId);
	if (!candidate || candidate.route.length < 2) {
		return undefined;
	}

	const source = graph.getNodeAttributes(visual.source);
	const target = graph.getNodeAttributes(visual.target);
	const first = candidate.route[0];
	const last = candidate.route.at(-1);
	if (!first || !last) {
		return undefined;
	}
	const forwardDistance =
		distanceSquared(first, source) + distanceSquared(last, target);
	const reverseDistance =
		distanceSquared(first, target) + distanceSquared(last, source);
	return reverseDistance < forwardDistance
		? { ...candidate, route: [...candidate.route].reverse() }
		: candidate;
}

function collectFlowRouteIndex(
	graph: RuntimeGraph,
	paths?: ReadonlyMap<string, PlanarEdgeRoute>,
): Map<string, FlowRouteCandidate> {
	const index = new Map<string, FlowRouteCandidate>();
	graph.forEachEdge((runtimeEdgeId, attributes) => {
		const base = paths?.get(runtimeEdgeId)?.parallelPath;
		const kind = base?.kind ?? attributes.flowRouteKind;
		const points = base?.points ?? attributes.flowRoute;
		// Layout routes outlive visibility changes. Timeline playback reuses this
		// index, so hidden edges must retain their curve geometry as well.
		// Actual drawing and picking still filter hidden edges separately.
		if (!kind || !points?.length) {
			return;
		}
		const logicalEdgeId = attributes.logicalEdgeId ?? runtimeEdgeId;
		const key = attributes.parallelGroupKey ?? logicalEdgeId;
		const candidate: FlowRouteCandidate = {
			logicalEdgeId,
			lane: Math.abs(attributes.parallelLane ?? 0),
			route: points,
			kind,
			direction: base?.direction ?? attributes.flowRouteDirection,
		};
		const existing = index.get(key);
		if (
			!existing ||
			candidate.lane < existing.lane ||
			(candidate.lane === existing.lane &&
				candidate.logicalEdgeId.localeCompare(existing.logicalEdgeId) <
					0)
		) {
			index.set(key, candidate);
		}
	});
	return index;
}

function createPath(route: ParallelCanvasRoute): Path2D | undefined {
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

function snapToPrimaryAxis(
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

function snapToFlowAxis(
	direction: FlowDirection,
	vector: ViewportPoint,
): ViewportPoint {
	const horizontal = direction === 'LR' || direction === 'RL';
	const primary = horizontal ? vector.x : vector.y;
	const fallbackSign = direction === 'RL' || direction === 'DT' ? -1 : 1;
	const sign = Math.sign(primary) || fallbackSign;
	return horizontal ? { x: sign, y: 0 } : { x: 0, y: sign };
}

function normalize(point: ViewportPoint): ViewportPoint {
	const length = Math.hypot(point.x, point.y) || 1;
	return { x: point.x / length, y: point.y / length };
}

function add(left: ViewportPoint, right: ViewportPoint): ViewportPoint {
	return { x: left.x + right.x, y: left.y + right.y };
}

function interpolateViewport(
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

function boundsOf(points: readonly ViewportPoint[]) {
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

function intersectsViewport(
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

function distanceToSegment(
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
