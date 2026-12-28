import { createPlanarScene, type PlanarScene } from '../planar-scene';
import { createRoutedEdgeProgram } from './routed-edge-program';
import { getEdgeType } from '@/graph/model/graphology-adapter';
import { deferredProgram } from './deferred-program';
import { installSigmaWheel } from './sigma-wheel';
import { withAlpha } from '@/graph/styles/graph-styles';
import { flowTextBoxBadgeAnchor } from '@/graph/flow-text-box';
import { createFlowTextNodeProgram } from './flow-text-node-program';
import { syncFlowTextBoxes, isInsideFlowTextBox } from '@/graph/flow-text-box';
import Sigma from 'sigma';
import { getPixelRatio } from 'sigma/utils';
import { installHoverPicking } from './sigma-hover-picking';
import { installPickingTextureReuse } from './sigma-picking-textures';
import { SigmaSizeIndex } from './sigma-size-index';
import { SigmaLabelOccupancy } from './sigma-label-geometry';
import { setSigmaExportResolution } from './sigma-export-resolution';
import type { ExportViewport } from '@/graph/renderers/renderer-export';
import {
	flowTitleReferenceExtent,
	flowTextLayoutReferenceExtent,
} from '@/graph/renderers/flow-title-viewport';
import {
	PlanarPerformance,
	isPlanarPerformanceLoggingEnabled,
} from '@/graph/renderers/planar-performance';
import { AlphaNodeCircleProgram } from './sigma-alpha-programs';
import type { LabelPosition } from '@/core/types';
import {
	type GraphPosition,
	type RuntimeEdgeAttributes,
	type RuntimeGraph,
	type RuntimeNodeAttributes,
} from '@/graph/model/graphology-adapter';
import { immediateNeighborhood } from '@/graph/model/neighborhood';
import type { GraphPalette } from '@/graph/styles/graph-styles';
import {
	resolveThreeLabelStyle,
	type LabelThemeConfig,
	type ResolvedLabelStyle,
} from '@/graph/renderers/renderer-label-style';
import { calculateLabelOpacity } from '@/graph/renderers/sigma/label-opacity';
import {
	ArrowEdgeProgram,
	ChevronArrowEdgeProgram,
	DashDotArrowEdgeProgram,
	DashDotChevronArrowEdgeProgram,
	DashDotEdgeProgram,
	DashedChevronArrowEdgeProgram,
	DashedArrowEdgeProgram,
	DashedEdgeProgram,
	DottedChevronArrowEdgeProgram,
	DottedArrowEdgeProgram,
	DottedEdgeProgram,
	SolidEdgeProgram,
} from '@/graph/renderers/sigma/patterned-edge-program';
import {
	createEdgeLabelDrawer,
	createNodeHoverDrawer,
	createNodeLabelDrawer,
} from '@/graph/renderers/sigma/sigma-label-rendering';
import { CanvasTextWidthCache } from '@/graph/renderers/sigma/canvas-text-metrics';
import { getZoomAwareLabelSize } from '@/graph/renderers/sigma/sigma-label-geometry';
import {
	type FlowBranchFade,
	reduceSigmaEdge,
	reduceSigmaNode,
} from '@/graph/renderers/sigma/sigma-hover-policy';
import {
	GroupOverlayLayer,
	type GroupInteractionCallbacks,
	type GroupOverlayGroup,
} from '@/graph/renderers/sigma/sigma-group-overlay';
import { LayoutGroupLayer } from '@/graph/renderers/sigma/sigma-layout-group-layer';
import { SigmaParallelEdgeLayer } from '@/graph/renderers/sigma/sigma-parallel-edge-layer';
import type { LayoutGroupGeometry } from '@/layouts/group-geometry';
import type { PlanarEdgeRoute } from '@/layouts/planar-geometry';
import {
	NodeDiamondProgram,
	NodeHexagonProgram,
	NodeSquareProgram,
	NodeStarProgram,
	NodeTriangleProgram,
} from '@/graph/renderers/sigma/node-shape-programs';
import type { RendererCapabilities } from '@/graph/renderers/renderer-capabilities';
import type { PlanarGraphUpdate } from '@/graph/renderers/renderer-contracts';
import type { PlanarRendererOptions } from '@/graph/renderers/renderer-options';
import {
	getPlanarLabelVisualScale,
	getPlanarGraphExtent,
	calculateSigmaCompatibleFitZoom,
	PLANAR_WHEEL_ZOOM_FACTOR,
	planarZoomToSizeRatio,
} from '@/graph/renderers/planar-viewport-scale';
import {
	createSigmaHoverRefreshIndex,
	createSigmaHoverRefreshPlan,
	SigmaHoverRefreshCoordinator,
	type SigmaHoverRefreshIndex,
	type SigmaHoverRefreshState,
} from '@/graph/renderers/sigma/sigma-hover-refresh';
export type {
	GroupGeometry,
	GroupInteractionCallbacks,
} from '@/graph/renderers/sigma/sigma-group-overlay';

// Allocate the drawing buffer at its final size before getContext. Resizing
// a live WebGL buffer from 300x150 can block on the GPU during the first frame.
// Sigma still owns the viewport, picking textures, and all subsequent resizes.
class SizedSigma extends Sigma<RuntimeNodeAttributes, RuntimeEdgeAttributes> {
	override createCanvas(id: string, options?: Parameters<Sigma['createCanvas']>[1]) {
		const canvas = super.createCanvas(id, options);
		if (id === 'edges' || id === 'nodes' || id === 'hoverNodes') {
			const host = this.getContainer();
			const ratio = getPixelRatio();
			canvas.width = Math.max(1, host.offsetWidth) * ratio;
			canvas.height = Math.max(1, host.offsetHeight) * ratio;
		}
		return canvas;
	}
}

export class SigmaRenderer {
	readonly instance: Sigma<RuntimeNodeAttributes, RuntimeEdgeAttributes>;
	private diagnostics?: PlanarPerformance;
	private diagnosticManualGroups = new Set<string>();
	private diagnosticLayoutGroups = new Set<string>();
	private graph: RuntimeGraph;
	private palette: GraphPalette;
	readonly capabilities: RendererCapabilities = {
		kind: 'sigma',
		supportsGroupOverlay: true,
		supportsLayoutGroupGeometry: true,
		supportsManualLayout: false,
		supportsEdgePicking: true,
		supportsNodeDragging: true,
		supportsConnectionMoveScheduling: false,
		supportsExternal2DForceSimulation: true,
	};
	private selectedNodeId?: string;
	private selectedEdgeId?: string;
	private selectedGroupId?: string;
	private hoveredEdgeId?: string;
	private hoveredNodeId?: string;
	private pinnedNodeId?: string;
	private flowBranchFade?: FlowBranchFade;
	private flowShortcutEdges?: ReadonlySet<string>;
	private hoverMode: import('@/settings/settings').NodeHoverMode = 'local';
	private hoveredNeighborhood = new Set<string>();
	private fadeDistance: number;
	private labelPosition: LabelPosition;
	private labelOffset: number;
	private labelMaxWidth = 0;
	private labelBold: boolean;
	private labelItalic: boolean;
	private labelTheme: LabelThemeConfig;
	private labelColors: ResolvedLabelStyle;
	private forceLabels: boolean;
	private avoidLabelOverlap: boolean;
	private scaleLabelsWithZoom: boolean;
	private forceMotionActive = false;
	private readonly groupOverlayLayer: GroupOverlayLayer;
	private readonly layoutGroupLayer: LayoutGroupLayer;
	private parallelEdgeStyle: 'straight' | 'curve' = 'straight';
	private readonly parallelEdgeLayer: SigmaParallelEdgeLayer;
	private scene: PlanarScene;
	private edgeLabelsEnabled = false;
	private pendingRoutes?: ReadonlyMap<string, PlanarEdgeRoute>;
	private hoverRefreshIndex: SigmaHoverRefreshIndex;
	private readonly wheel: ReturnType<typeof installSigmaWheel>;
	private readonly disposeHoverPicking: () => void;
	private readonly disposePickingTextures: () => void;
	private readonly hoverRefreshCoordinator: SigmaHoverRefreshCoordinator;
	private readonly textWidthCache = new CanvasTextWidthCache();
	private readonly zoomLevelListeners = new Set<(level: number) => void>();
	private readonly labelOccupancy = new SigmaLabelOccupancy((grid) => {
		// The first label sees the current frame's camera and reduced display data.
		const instance = this.instance;
		if (!instance) return;
		const { width, height } = instance.getDimensions();
		const scale = instance.scaleSize(1);
		const local =
			this.hoveredNeighborhood.size > 0 &&
			!this.graph.getAttribute('traceActive');
		const reserve = (id: string, attributes: RuntimeNodeAttributes) => {
			if (
				attributes.isBend ||
				attributes.flowTextBox ||
				(!local &&
					attributes.flowLabel &&
					this.labelPosition !== 'auto')
			)
				return;
			const data = instance.getNodeDisplayData(id);
			if (!data || data.hidden || data.size <= 0) return;
			const { x, y } = instance.framedGraphToViewport(data);
			const radius = data.size * scale + 1;
			if (
				x + radius < 0 ||
				y + radius < 0 ||
				x - radius > width ||
				y - radius > height
			)
				return;
			grid.reserveNode(id, x, y, radius);
		};
		// Only focused nodes compete for space. Avoid a full scan on every pan.
		if (local) {
			for (const id of this.hoveredNeighborhood) {
				if (this.graph.hasNode(id))
					reserve(id, this.graph.getNodeAttributes(id));
			}
		} else this.graph.forEachNode(reserve);
	});
	private renderedSizeRatio = 1;
	private overviewRadius = Infinity;

	// At fit zoom a long first layer may have less space per row than a
	// standard circle's diameter. Keep a visible gap without writing a new
	// style or scanning nodes on wheel events. Hover can still enlarge a dot.
	private syncOverviewRadius(container?: HTMLElement): void {
		const pitch = this.scene?.graph?.getAttribute('flowMinSpacing');
		if (!pitch) {
			this.overviewRadius = Infinity;
			return;
		}
		const viewport = container
			? { width: container.clientWidth, height: container.clientHeight }
			: this.instance.getDimensions();
		const scale = calculateSigmaCompatibleFitZoom(
			this.scene.extent ?? getPlanarGraphExtent(this.graph),
			viewport,
		);
		this.overviewRadius = Math.max(3, pitch * scale * 0.375);
	}

	private sizeIndex = new SigmaSizeIndex();
	private readonly dropSize = ({ key }: { key: string }) =>
		this.sizeIndex.update(key, undefined);
	private readonly clearSizes = () => {
		this.sizeIndex = new SigmaSizeIndex();
	};
	private readonly prepareFrame = (): void => {
		this.labelOccupancy.clear();
		const ratio = this.instance.getCamera().getState().ratio;
		const previous = this.renderedSizeRatio;
		if (ratio === previous) return;
		this.renderedSizeRatio = ratio;
		const minRatio = Math.min(previous, ratio);
		if (minRatio >= 1) return;
		const nodes = this.sizeIndex.affected(
			minRatio,
			this.selectedNodeId,
			this.getActiveHoverNodeId(),
		);
		// Sigma emits beforeRender before processing its pending indices.
		// Rebuild label priority and native arrow endpoints in that same frame.
		if (nodes.length)
			this.instance.refresh({
				partialGraph: { nodes },
				skipIndexation: false,
				schedule: true,
			});
	};

	private readonly handleCameraUpdated = (): void => {
		this.emitZoomLevel();
	};

	constructor(options: PlanarRendererOptions) {
		this.avoidLabelOverlap = options.avoidLabelOverlap ?? true;
		const {
			graph,
			container,
			palette,
			fadeDistance,
			labelSize,
			scaleLabelsWithZoom,
			labelBold,
			labelItalic,
			labelPosition,
			labelOffset,
			labelDensity,
			forceLabels,
			labelLightTextColor,
			labelLightBackgroundColor,
			labelLightBackgroundOpacity,
			labelDarkTextColor,
			labelDarkBackgroundColor,
			labelDarkBackgroundOpacity,
		} = options;
		this.graph = graph;
		this.scene = createPlanarScene(graph, options.edgeRoutes);
		this.syncOverviewRadius(container);
		this.edgeLabelsEnabled = graph.someEdge((_id, edge) => !!edge.label);
		this.parallelEdgeStyle = options.parallelEdgeStyle ?? 'straight';
		this.palette = palette;
		this.fadeDistance = fadeDistance;
		this.scaleLabelsWithZoom = scaleLabelsWithZoom;
		this.labelPosition = labelPosition;
		this.labelOffset = labelOffset;
		this.labelMaxWidth = options.labelMaxWidth ?? 0;
		this.labelBold = labelBold;
		this.labelItalic = labelItalic;
		this.labelTheme = {
			labelLightTextColor,
			labelLightBackgroundColor,
			labelLightBackgroundOpacity,
			labelDarkTextColor,
			labelDarkBackgroundColor,
			labelDarkBackgroundOpacity,
		};
		this.labelColors = resolveThreeLabelStyle(palette, this.labelTheme);
		this.forceLabels = forceLabels;
		syncFlowTextBoxes(graph, options, container.ownerDocument);
		const edgePrograms = {
			line: deferredProgram(SolidEdgeProgram),
			arrow: deferredProgram(ArrowEdgeProgram),
			dashed: deferredProgram(DashedEdgeProgram),
			'dashed-arrow': deferredProgram(DashedArrowEdgeProgram),
			'chevron-arrow': deferredProgram(ChevronArrowEdgeProgram),
			'dashed-chevron-arrow': deferredProgram(
				DashedChevronArrowEdgeProgram,
			),
			dotted: deferredProgram(DottedEdgeProgram),
			'dotted-arrow': deferredProgram(DottedArrowEdgeProgram),
			'dotted-chevron-arrow': deferredProgram(
				DottedChevronArrowEdgeProgram,
			),
			'dash-dot': deferredProgram(DashDotEdgeProgram),
			'dash-dot-arrow': deferredProgram(DashDotArrowEdgeProgram),
			'dash-dot-chevron-arrow': deferredProgram(
				DashDotChevronArrowEdgeProgram,
			),
		};
		this.instance = new SizedSigma(
			graph,
			container,
			{
				allowInvalidContainer: true,
				enableEdgeEvents: true,
				minCameraRatio: 0.25,
				maxCameraRatio: 4,
				zoomingRatio: PLANAR_WHEEL_ZOOM_FACTOR,
				zoomToSizeRatioFunction: planarZoomToSizeRatio,
				doubleClickZoomingDuration: 0,
				doubleClickZoomingRatio: 1,
				defaultEdgeType: 'line',
				edgeProgramClasses: {
					...edgePrograms,
					routed: createRoutedEdgeProgram(edgePrograms),
				},
				nodeProgramClasses: {
					'flow-text-box': deferredProgram(
						createFlowTextNodeProgram(() =>
							this.scaleTextBoxSize(1),
						),
					),
					circle: deferredProgram(AlphaNodeCircleProgram),
					square: deferredProgram(NodeSquareProgram),
					diamond: deferredProgram(NodeDiamondProgram),
					triangle: deferredProgram(NodeTriangleProgram),
					hexagon: deferredProgram(NodeHexagonProgram),
					star: deferredProgram(NodeStarProgram),
				},
				nodeReducer: (node, data) => {
					if (
						!data.flowTextBox &&
						!data.isBend &&
						data.size > this.overviewRadius
					)
						data = {
							...data,
							size: Math.max(data.size / 2, this.overviewRadius),
						};
					this.sizeIndex.update(
						node,
						data.isBend || data.flowTextBox ? undefined : data.size,
					);
					const reduced = reduceSigmaNode(
						node,
						data,
						this.getHoverState(),
						this.palette,
					);
					return data.flowTextBox && !data.isBend
						? {
								...reduced,
								type: 'flow-text-box',
								textBoxBorderWidth: reduced.highlighted
									? 2.5
									: 1.5,
								label: data.flowTextBox.text,
								forceLabel: true,
								size: this.textBoxDisplaySize(
									Math.max(
										data.flowTextBox.width,
										data.flowTextBox.height,
									) / 2,
								),
								textBoxBackground: withAlpha(
									this.palette.background ??
										this.palette.labelBackground,
									data.opacity ?? 1,
								),
							}
						: reduced;
				},
				edgeReducer: (edge, data) => {
					const display = reduceSigmaEdge(
						data,
						this.getHoverState(),
						this.palette,
						this.graph.extremities(edge),
						edge,
					);
					const layoutRoute = this.scene.routes?.get(edge);
					if (!layoutRoute) return display;
					return {
						...display,
						type: 'routed',
						layoutRoute,
						strokeType: getEdgeType(data.lineStyle, false),
						arrowType: layoutRoute.arrow
							? getEdgeType(data.lineStyle, true, data.arrowStyle)
							: undefined,
					};
				},
				defaultDrawNodeLabel: createNodeLabelDrawer(
					(baseSize) => this.getRenderedLabelSize(baseSize),
					() => this.getCurrentLabelOpacity(),
					() => this.labelPosition,
					() => this.labelOffset,
					() => this.getLabelColor(),
					() => this.getLabelBackground(),
					() => this.getLabelStyle(),
					this.textWidthCache,
					() =>
						this.pinnedNodeId ||
						(this.hoverMode === 'local' && this.hoveredNodeId)
							? 0
							: this.labelMaxWidth,
					(size) => this.scaleTextBoxSize(size),
					this.labelOccupancy,
					() => this.avoidLabelOverlap,
					() => this.labelMaxWidth === 0,
				),
				defaultDrawNodeHover: createNodeHoverDrawer(
					(baseSize) => this.getRenderedLabelSize(baseSize),
					() => this.getCurrentLabelOpacity(),
					() => this.labelPosition,
					() => this.labelOffset,
					() => this.getLabelColor(),
					() => this.getLabelBackground(),
					() => this.getLabelStyle(),
					this.textWidthCache,
					() => 0,
					(size) => this.scaleTextBoxSize(size),
					() => this.labelMaxWidth === 0,
					this.labelOccupancy,
				),
				defaultDrawEdgeLabel: createEdgeLabelDrawer(
					(baseSize) => this.getRenderedLabelSize(baseSize),
					() => this.getCurrentLabelOpacity(),
					this.textWidthCache,
					() => this.labelMaxWidth,
				),
				renderEdgeLabels: this.edgeLabelsEnabled,
				labelColor: { color: palette.label },
				labelSize,
				edgeLabelSize: labelSize,
				labelWeight: this.getLabelWeight(),
				labelDensity,
				labelRenderedSizeThreshold: 0,
				zIndex: true,
			},
		);
		this.instance
			.getMouseCaptor()
			.on('doubleClick', (event: { preventSigmaDefault(): void }) => {
				event.preventSigmaDefault();
			});
		this.instance
			.getTouchCaptor()
			.on('doubletap', (event: { preventSigmaDefault(): void }) => {
				event.preventSigmaDefault();
			});
		this.parallelEdgeLayer = new SigmaParallelEdgeLayer(
			this.instance,
			() => this.graph,
			() => ({
				flowBranchFade: this.graph.getAttribute('traceActive')
					? undefined
					: this.flowBranchFade,
				flowShortcuts: this.getFlowShortcuts(),
				activeHoverNodeId: this.graph.getAttribute('traceActive')
					? undefined
					: this.getActiveHoverNodeId(),
				parallelEdgeStyle: this.parallelEdgeStyle,
				localHover: this.hoverMode === 'local',
				pinnedNodeId: this.graph.getAttribute('traceActive')
					? undefined
					: this.pinnedNodeId,
				forceMotionActive: this.forceMotionActive,
				selectedEdgeId: this.selectedEdgeId,
				hoveredEdgeId: this.hoveredEdgeId,
				selectedEdgeColor: this.palette.selected,
				mutedEdgeColor: this.palette.mutedEdge,
				background: this.palette.background,
			}),
			() => this.getCurrentLabelOpacity(),
			this.textWidthCache,
			() => this.labelMaxWidth,
			(baseSize) => this.getRenderedLabelSize(baseSize),
			() => this.scene.routes,
		);
		this.groupOverlayLayer = new GroupOverlayLayer(
			this.instance,
			() => this.graph,
			() => ({
				size: this.getRenderedLabelSize(
					this.instance.getSetting('labelSize'),
				),
				position: this.labelPosition,
				offset: this.labelOffset,
				bold: this.labelBold,
				italic: this.labelItalic,
			}),
			() => this.resize(),
		);
		this.layoutGroupLayer = new LayoutGroupLayer(
			this.instance,
			this.textWidthCache,
		);
		this.hoverRefreshIndex = createSigmaHoverRefreshIndex(this.graph);
		this.hoverRefreshCoordinator = new SigmaHoverRefreshCoordinator(
			container.ownerDocument.defaultView ?? window,
			this.readHoverRefreshState(),
			(previous, next) => this.applyHoverRefresh(previous, next),
		);
		this.raiseHoverLabelLayer();
		this.wheel = installSigmaWheel(this.instance);
		this.disposePickingTextures = installPickingTextureReuse(this.instance);
		this.disposeHoverPicking = installHoverPicking(
			this.instance,
			() => this.forceMotionActive,
			() => this.hoverRefreshCoordinator.flush(),
			() => this.scene.routes,
		);
		this.diagnostics = new PlanarPerformance({
			owner: this,
			engine: 'sigma',
			container,
			snapshot: () => ({
				nodes: this.graph.order,
				runtimeEdges: this.graph.size,
				displayedNodeLabels:
					this.instance.getNodeDisplayedLabels().size,
				displayedNativeEdgeLabels: this.edgeLabelsEnabled
					? this.instance.getEdgeDisplayedLabels().size
					: 0,
				groups: new Set([
					...this.diagnosticManualGroups,
					...this.diagnosticLayoutGroups,
				]).size,
				forceLabels: this.forceLabels,
			}),
			attach: (session) => {
				let started = 0;
				let processStarted = 0;
				const beforeProcess = () => {
					processStarted = performance.now();
				};
				const afterProcess = () =>
					session.record(
						'process',
						performance.now() - processStarted,
					);
				const before = () => {
					started = performance.now();
				};
				const after = () => {
					session.record('render', performance.now() - started);
					session.paint();
				};
				const updated = () => session.record('graphAttributeBatch');
				this.instance.on('beforeRender', before);
				this.instance.on('afterRender', after);
				this.instance.on('beforeProcess', beforeProcess);
				this.instance.on('afterProcess', afterProcess);
				this.graph.on('eachNodeAttributesUpdated', updated);
				const graph = this.graph;
				return () => {
					this.instance.off('beforeRender', before);
					this.instance.off('afterRender', after);
					this.instance.off('beforeProcess', beforeProcess);
					this.instance.off('afterProcess', afterProcess);
					graph.off('eachNodeAttributesUpdated', updated);
				};
			},
		});
		this.syncFlowTitleReference();
		this.graph.on('nodeDropped', this.dropSize);
		this.graph.on('cleared', this.clearSizes);
		this.instance.on('beforeRender', this.prepareFrame);
		this.instance.getCamera().on('updated', this.handleCameraUpdated);
		if (
			this.scaleLabelsWithZoom ||
			graph.someNode((_id, node) => !!node.flowTextBox)
		) {
			// Sigma draws once inside its constructor, before this.instance is assigned.
			// Redraw now so the initialization fallback is replaced by the zoomed size.
			this.refresh();
		}
	}

	get runtimeGraph(): RuntimeGraph {
		return this.graph;
	}

	private spacingBoundsHeld = false;
	private useTextLayoutReference = true;
	private hasFlowTitles = false;

	private hasTextLayoutReference(): boolean {
		return (
			this.useTextLayoutReference &&
			this.graph.someNode((_id, node) => !!node.flowTextBox)
		);
	}
	private flowTitleGroups: GroupOverlayGroup[] = [];

	private syncFlowTitleReference(): void {
		if (
			!this.hasFlowTitles &&
			!this.hasTextLayoutReference() &&
			!this.scene?.extent
		)
			return;
		const held = this.spacingBoundsHeld
			? this.instance.getCustomBBox()
			: null;
		const base = held
			? {
					...held,
					center: {
						x: (held.x[0] + held.x[1]) / 2,
						y: (held.y[0] + held.y[1]) / 2,
					},
					normalizationRatio:
						Math.max(
							held.x[1] - held.x[0],
							held.y[1] - held.y[0],
						) || 1,
				}
			: (this.scene?.extent ?? getPlanarGraphExtent(this.graph));
		const extent = this.hasTextLayoutReference()
			? flowTextLayoutReferenceExtent(base, this.instance.getDimensions())
			: this.hasFlowTitles
				? flowTitleReferenceExtent(
						base,
						this.instance.getDimensions(),
						held ? [] : this.flowTitleGroups,
					)
				: base;
		// HEB paths often stay entirely inside the nodes' bounds. In that case
		// Sigma already used the correct normalization in its constructor.
		const previous =
			this.instance.getCustomBBox() ??
			(this.scene?.extent &&
			!this.hasFlowTitles &&
			!this.hasTextLayoutReference()
				? this.instance.getBBox()
				: null);
		if (
			previous &&
			previous.x[0] === extent.x[0] &&
			previous.x[1] === extent.x[1] &&
			previous.y[0] === extent.y[0] &&
			previous.y[1] === extent.y[1]
		)
			return;
		this.instance.setCustomBBox({ x: extent.x, y: extent.y });
		// setCustomBBox only schedules a render in Sigma 3. Reprocess node
		// normalization as well, or the new frame uses stale normalized positions.
		this.instance.scheduleRefresh();
	}

	setGraph(graph: RuntimeGraph, options?: PlanarGraphUpdate): void {
		this.wheel?.cancel();
		if (options?.preserveViewportScale) {
			this.holdCurrentBounds();
			this.spacingBoundsHeld = true;
		} else if (this.spacingBoundsHeld) {
			this.spacingBoundsHeld = false;
			this.clearHeldBounds();
		}
		this.diagnostics?.setEnabled(false);
		const hadTextReference = this.hasTextLayoutReference();
		this.graph.off('nodeDropped', this.dropSize);
		this.graph.off('cleared', this.clearSizes);
		this.clearSizes();
		const hadRoutes = !!this.scene?.extent;
		this.scene = createPlanarScene(graph, this.pendingRoutes);
		this.pendingRoutes = undefined;
		if (this.graph !== graph) {
			this.flowShortcutEdges = undefined;
			this.flowBranchFade = undefined;
		}
		this.graph = graph;
		if (
			!options?.preserveViewportScale ||
			!graph.hasAttribute('flowMinSpacing')
		)
			this.syncOverviewRadius();
		// The incoming frame already redraws the parallel edge layer.
		if (options?.parallelEdgeStyle)
			this.parallelEdgeStyle = options.parallelEdgeStyle;
		this.graph.on('nodeDropped', this.dropSize);
		this.graph.on('cleared', this.clearSizes);
		if (
			(hadTextReference || hadRoutes) &&
			!this.hasTextLayoutReference() &&
			!this.scene.extent &&
			!this.spacingBoundsHeld
		)
			this.instance.setCustomBBox(null);
		this.hoverRefreshIndex = createSigmaHoverRefreshIndex(graph);
		if (this.pinnedNodeId && !graph.hasNode(this.pinnedNodeId)) {
			this.pinnedNodeId = undefined;
		}
		this.updateHoveredNeighborhood();
		this.hoverRefreshCoordinator.synchronize(this.readHoverRefreshState());
		// setGraph renders synchronously. Install the incoming route bounds
		// before normalization and only then change Sigma's display settings.
		if (
			this.scene.extent &&
			!this.spacingBoundsHeld &&
			!this.hasTextLayoutReference()
		) {
			const { x, y } = this.scene.extent;
			this.instance.setCustomBBox({ x, y });
		}
		this.parallelEdgeLayer.invalidate();
		this.instance.setGraph(graph);
		this.syncEdgeLabels();
		this.syncFlowTitleReference();
		this.diagnostics?.setEnabled(isPlanarPerformanceLoggingEnabled());
		this.syncGroupFocus();
		this.groupOverlayLayer.update();
	}

	setPalette(palette: GraphPalette): void {
		// A chart switch supplies a fresh object just before setGraph. Avoid
		// painting the outgoing graph again when the theme has not changed.
		const keys = Object.keys({
			...this.palette,
			...palette,
		}) as (keyof GraphPalette)[];
		if (keys.every((key) => this.palette[key] === palette[key])) return;
		this.palette = palette;
		this.updateLabelColors();
		this.refresh();
	}

	refresh(): void {
		this.hoverRefreshCoordinator.synchronize(this.readHoverRefreshState());
		this.syncGroupFocus();
		this.instance.refresh();
	}

	/** Sigma scans all links and copies display data for each eligible
	 * label on every pan or zoom, even when the graph has no link labels. */
	private syncEdgeLabels(): void {
		const enabled = this.graph.someEdge((_id, edge) => !!edge.label);
		if (enabled === Boolean(this.edgeLabelsEnabled)) return;
		this.edgeLabelsEnabled = enabled;
		this.instance.setSetting('renderEdgeLabels', enabled);
	}

	refreshGraphStyles(changedNodeIds?: readonly string[]): void {
		// Color/opacity-only changes arrive via mergeNodeAttributes. Sigma 3
		// already runs the node reducer and queues a frame for each event.
		// Leave pending hover work and the afterRender overlays intact.
		if (changedNodeIds !== undefined) return;
		this.syncEdgeLabels();
		this.parallelEdgeLayer.refreshRoutingIndex();
		this.updateHoveredNeighborhood();
		this.refresh();
	}

	refreshGraphVisibility(changes: {
		nodeIds: readonly string[];
		edgeIds: readonly string[];
	}): void {
		this.parallelEdgeLayer.refreshRoutingIndex();
		if (this.flowShortcutEdges) this.hoverRefreshCoordinator.flush();
		const previous = this.hoveredNeighborhood;
		this.updateHoveredNeighborhood();
		this.hoverRefreshCoordinator.synchronize(this.readHoverRefreshState());
		this.instance.refresh({
			partialGraph: {
				nodes: [
					...new Set([
						...changes.nodeIds,
						...previous,
						...this.hoveredNeighborhood,
					]),
				].filter((id) => this.graph.hasNode(id)),
				edges: [...changes.edgeIds],
			},
			skipIndexation: true,
			schedule: true,
		});
	}

	beginForceMotion(): void {
		if (this.forceMotionActive) return;
		// The first tick may precede Sigma processing the newly installed graph.
		// Let automatic settling recompute normalization instead of locking the
		// previous scene's bounds (or the initial unit square).
		this.forceMotionActive = true;
		this.instance.scheduleRefresh();
	}

	setOpeningBounds(
		bounds: { x: [number, number]; y: [number, number] } | null,
		first: boolean,
	): void {
		this.instance.setCustomBBox(bounds);
		if (first) this.instance.refresh();
	}

	holdForceDragBounds(): void {
		if (this.instance.getCustomBBox()) return;
		const { x, y } = getPlanarGraphExtent(this.graph);
		this.instance.setCustomBBox({ x, y });
		this.instance.scheduleRefresh();
	}

	endForceMotion(): void {
		if (!this.forceMotionActive) return;
		this.forceMotionActive = false;
		this.refresh();
	}

	setGroups(
		groups: GroupOverlayGroup[],
		callbacks?: GroupInteractionCallbacks,
	): void {
		const hadFlowTitles = this.hasFlowTitles;
		this.flowTitleGroups = groups.filter(
			(group) => !!group.titleBandHeight,
		);
		this.hasFlowTitles = groups.some((group) => !!group.titleBandHeight);
		if (this.hasFlowTitles || this.hasTextLayoutReference())
			this.syncFlowTitleReference();
		else if (this.scene?.extent) this.syncFlowTitleReference();
		else if (hadFlowTitles) {
			this.instance.setCustomBBox(null);
			this.instance.scheduleRefresh();
		}
		this.groupOverlayLayer.setGroups(groups, callbacks);
		this.diagnosticManualGroups = new Set(groups.map((group) => group.id));
		this.syncGroupFocus();
	}

	setLayoutGroupGeometries(
		geometries: readonly LayoutGroupGeometry[],
		getGroupNodeIds?: (groupId: string) => Iterable<string>,
	): void {
		this.layoutGroupLayer.setGeometries(geometries, getGroupNodeIds);
		this.diagnosticLayoutGroups = new Set(
			geometries.map((group) => group.groupId),
		);
		this.syncGroupFocus();
	}

	// Staged until setGraph: never expose the new paths on the outgoing graph.
	setLayoutEdgeRoutes(routes?: ReadonlyMap<string, PlanarEdgeRoute>): void {
		this.pendingRoutes = routes;
	}

	getGroupAtViewportPosition(position: {
		x: number;
		y: number;
	}): string | undefined {
		return (
			this.groupOverlayLayer.getGroupAtViewportPosition(position) ??
			this.layoutGroupLayer.getGroupAtViewportPosition(position)
		);
	}

	viewportToGraphPosition(position: { x: number; y: number }): {
		x: number;
		y: number;
	} {
		return this.instance.viewportToGraph(position);
	}

	graphToViewportPosition(position: { x: number; y: number }): {
		x: number;
		y: number;
	} {
		return this.instance.graphToViewport(position);
	}

	onNodeBadgeFrame(listener: () => void): () => void {
		this.instance.on('afterRender', listener);
		return () => this.instance.off('afterRender', listener);
	}

	getNodeBadgeAnchor(nodeId: string) {
		const data = this.instance.getNodeDisplayData(nodeId);
		if (!data || data.hidden) return undefined;
		const box = this.graph.getNodeAttribute(nodeId, 'flowTextBox');
		if (box)
			return flowTextBoxBadgeAnchor(
				this.instance.framedGraphToViewport(data),
				box,
				this.scaleTextBoxSize(1),
			);
		return {
			...this.instance.framedGraphToViewport(data),
			radius: this.instance.scaleSize(data.size),
		};
	}

	getNodePosition(nodeId: string): GraphPosition | undefined {
		if (!this.graph.hasNode(nodeId)) return undefined;
		const { x, y } = this.graph.getNodeAttributes(nodeId);
		return { x, y };
	}

	setNodePosition(nodeId: string, position: GraphPosition): void {
		if (!this.graph.hasNode(nodeId)) return;
		this.graph.mergeNodeAttributes(nodeId, position);
		this.refresh();
	}

	moveNodesBy(nodeIds: Iterable<string>, delta: GraphPosition): void {
		let moved = false;
		for (const nodeId of nodeIds) {
			const position = this.getNodePosition(nodeId);
			if (!position) continue;
			this.graph.mergeNodeAttributes(nodeId, {
				x: position.x + delta.x,
				y: position.y + delta.y,
			});
			moved = true;
		}
		if (moved) this.refresh();
	}

	setActiveDropGroup(groupId?: string): void {
		this.groupOverlayLayer.setActiveDropGroup(groupId);
	}

	setFlowBranchFade(strength: number): void {
		const weights = strength
			? this.graph.getAttribute('flowBranchWeights')
			: undefined;
		const previous = this.flowBranchFade;
		if (weights?.size) {
			if (previous?.weights === weights && previous.strength === strength)
				return;
			this.flowBranchFade = { weights, strength };
		} else {
			if (!previous) return;
			this.flowBranchFade = undefined;
		}
		this.hoverRefreshCoordinator.flush();
		const index = this.hoverRefreshIndex.runtimeEdgeIdsByLogicalEdge;
		const edges: string[] = [];
		for (const id of (this.flowBranchFade ?? previous)!.weights.keys())
			edges.push(...(index.get(id) ?? []));
		this.instance.refresh({
			partialGraph: { edges },
			skipIndexation: false,
			schedule: true,
		});
	}

	setFlowShortcutEdges(ids: ReadonlySet<string>): void {
		const previous = this.flowShortcutEdges;
		if (previous === ids || (!previous && !ids.size)) return;
		const edges: string[] = [];
		const index = this.hoverRefreshIndex.runtimeEdgeIdsByLogicalEdge;
		for (const id of previous ?? []) {
			if (!ids.has(id)) edges.push(...(index.get(id) ?? []));
		}
		for (const id of ids) {
			if (!previous?.has(id)) edges.push(...(index.get(id) ?? []));
		}
		this.hoverRefreshCoordinator.flush();
		this.flowShortcutEdges = ids.size ? ids : undefined;
		this.hoverRefreshCoordinator.synchronize(this.readHoverRefreshState());
		// A pending bounds or resize refresh has already emptied Sigma's
		// program indices. Re-evaluate only the changed edges, then let the
		// next frame index them together with that pending refresh.
		if (edges.length)
			this.instance.refresh({
				partialGraph: { edges },
				skipIndexation: false,
				schedule: true,
			});
	}

	private getFlowShortcuts() {
		if (!this.flowShortcutEdges) return undefined;
		return {
			ids: this.flowShortcutEdges,
			hoveredNodeId: this.hoveredNodeId,
			pinnedNodeId: this.pinnedNodeId,
			selectedNodeId: this.selectedNodeId,
			selectedEdgeId: this.selectedEdgeId,
		};
	}

	setSelected(nodeId?: string): void {
		if (this.selectedNodeId === nodeId) {
			return;
		}
		const previousNodeId = this.selectedNodeId;
		this.selectedNodeId = nodeId;
		const nodes = [previousNodeId, nodeId].filter(
			(id): id is string => id !== undefined && this.graph.hasNode(id),
		);
		if (nodes.length === 0) return;
		const edges = new Set<string>();
		if (this.flowShortcutEdges) {
			for (const id of nodes) {
				for (const edge of this.hoverRefreshIndex.runtimeEdgeIdsByNode.get(
					id,
				) ?? [])
					edges.add(edge);
			}
		}
		// Size and zIndex change, so retain indexation but defer the render.
		this.instance.refresh({
			partialGraph: { nodes, edges: [...edges] },
			skipIndexation: false,
			schedule: true,
		});
	}

	setSelectedEdge(edgeId?: string): void {
		if (this.selectedEdgeId === edgeId) return;
		this.selectedEdgeId = edgeId;
		this.refresh();
	}

	setSelectedGroup(groupId?: string): void {
		if (this.selectedGroupId === groupId) return;
		this.selectedGroupId = groupId;
		this.groupOverlayLayer.setSelectedGroup(groupId);
		this.layoutGroupLayer.setSelectedGroup(groupId);
	}

	setHoveredGroup(groupId?: string): void {
		this.layoutGroupLayer.setHoveredGroup(groupId);
	}

	setHoveredEdge(edgeId?: string): void {
		if (this.hoveredEdgeId === edgeId) return;
		this.hoveredEdgeId = edgeId;
		this.scheduleHoverRefresh();
	}

	clearHoveredEdge(edgeId: string): void {
		if (this.hoveredEdgeId !== edgeId) return;
		this.hoveredEdgeId = undefined;
		this.scheduleHoverRefresh();
	}

	setHovered(nodeId?: string): void {
		if (this.hoveredNodeId === nodeId) {
			return;
		}
		this.hoveredNodeId = nodeId;
		this.updateHoveredNeighborhood();
		this.scheduleHoverRefresh();
	}

	setFadeDistance(fadeDistance: number): void {
		this.fadeDistance = fadeDistance;
		this.refresh();
	}

	setHoverMode(mode: import('@/settings/settings').NodeHoverMode): void {
		if (this.hoverMode === mode) return;
		this.hoverMode = mode;
		this.updateHoveredNeighborhood();
		this.refresh();
	}

	/** Sigma's label culling radius uses its ordinary node-size units. */
	private textBoxDisplaySize(size: number): number {
		const instance = this.instance as
			Sigma<RuntimeNodeAttributes, RuntimeEdgeAttributes> | undefined;
		return this.scaleTextBoxSize(size) / (instance?.scaleSize(1) ?? 1);
	}

	private scaleTextBoxSize(size: number): number {
		return this.getRenderedLabelSize(size);
	}

	private syncTextBoxes(): void {
		syncFlowTextBoxes(
			this.graph,
			{
				labelSize: this.instance.getSetting('labelSize'),
				labelBold: this.labelBold,
				labelItalic: this.labelItalic,
				labelMaxWidth: this.labelMaxWidth,
			},
			this.instance.getContainer().ownerDocument,
		);
		this.refresh();
	}

	setLabelSize(labelSize: number): void {
		this.instance.setSettings({ labelSize, edgeLabelSize: labelSize });
		this.syncTextBoxes();
		this.groupOverlayLayer.update();
	}

	setScaleLabelsWithZoom(scaleLabelsWithZoom: boolean): void {
		if (this.scaleLabelsWithZoom === scaleLabelsWithZoom) return;
		this.scaleLabelsWithZoom = scaleLabelsWithZoom;
		this.refresh();
	}

	setLabelBold(labelBold: boolean): void {
		this.labelBold = labelBold;
		this.syncTextBoxes();
		this.instance.setSetting('labelWeight', this.getLabelWeight());
		this.refresh();
	}

	setLabelItalic(labelItalic: boolean): void {
		this.labelItalic = labelItalic;
		this.syncTextBoxes();
	}

	setLabelPosition(labelPosition: LabelPosition): void {
		this.labelPosition = labelPosition;
		this.refresh();
	}

	setLabelMaxWidth(value: number): void {
		this.labelMaxWidth = value;
		this.syncTextBoxes();
	}

	setLabelOffset(labelOffset: number): void {
		this.labelOffset = labelOffset;
		this.refresh();
	}

	setLabelTheme(labelTheme: LabelThemeConfig): void {
		this.labelTheme = labelTheme;
		this.updateLabelColors();
		this.refresh();
	}

	setParallelEdgeStyle(value: 'straight' | 'curve'): void {
		if (this.parallelEdgeStyle === value) return;
		this.parallelEdgeStyle = value;
		this.parallelEdgeLayer.update();
	}

	setLabelDensity(labelDensity: number): void {
		this.instance.setSetting('labelDensity', labelDensity);
	}

	setAvoidLabelOverlap(value: boolean): void {
		this.avoidLabelOverlap = value;
		this.instance.scheduleRender();
	}

	setForceLabels(forceLabels: boolean): void {
		this.forceLabels = forceLabels;
		this.refresh();
	}

	togglePinnedHover(nodeId: string): void {
		this.pinnedNodeId = this.pinnedNodeId === nodeId ? undefined : nodeId;
		this.updateHoveredNeighborhood();
		this.scheduleHoverRefresh();
	}

	clearPinnedHover(): void {
		if (!this.pinnedNodeId) {
			return;
		}
		this.pinnedNodeId = undefined;
		this.updateHoveredNeighborhood();
		this.scheduleHoverRefresh();
	}

	focusNode(nodeId: string): void {
		this.wheel?.cancel();
		const displayData = this.instance.getNodeDisplayData(nodeId);
		if (!displayData) {
			return;
		}
		const camera = this.instance.getCamera();
		void camera.animate(
			{
				x: displayData.x,
				y: displayData.y,
				ratio: Math.min(camera.getState().ratio, 0.35),
			},
			{ duration: 350 },
		);
	}

	centerViewport(position: GraphPosition): void {
		this.wheel?.cancel();
		const camera = this.instance.getCamera();
		const { width, height } = this.instance.getDimensions();
		const target = this.instance.viewportToFramedGraph(
			this.instance.graphToViewport(position),
		);
		const middle = this.instance.viewportToFramedGraph({
			x: width / 2,
			y: height / 2,
		});
		camera.setState({
			x: camera.x + target.x - middle.x,
			y: camera.y + target.y - middle.y,
		});
	}

	getNodeAtViewportPosition(position: {
		x: number;
		y: number;
	}): string | undefined {
		const hitTest = this.instance as unknown as {
			getNodeAtPosition(position: {
				x: number;
				y: number;
			}): string | null;
		};
		const nodeId = hitTest.getNodeAtPosition(position);
		if (!nodeId || !this.graph.hasNode(nodeId)) {
			return this.getNearestNodeAtViewportPosition(position);
		}
		return this.graph.getNodeAttribute(nodeId, 'isBend')
			? undefined
			: nodeId;
	}

	getEdgeAtViewportPosition(position: {
		x: number;
		y: number;
	}): string | undefined {
		return this.parallelEdgeLayer.getEdgeAtViewportPosition(position);
	}

	getLogicalEdgeId(runtimeEdgeId: string): string | undefined {
		if (!this.graph.hasEdge(runtimeEdgeId)) return undefined;
		const attributes = this.graph.getEdgeAttributes(runtimeEdgeId);
		return attributes.logicalEdgeId ?? runtimeEdgeId;
	}

	private getNearestNodeAtViewportPosition(position: {
		x: number;
		y: number;
	}): string | undefined {
		let closestNodeId: string | undefined;
		let closestDistance = Number.POSITIVE_INFINITY;
		const sizeScaler = this.instance as unknown as {
			scaleSize(size?: number): number;
		};
		this.graph.forEachNode((nodeId, attributes) => {
			if (attributes.isBend || attributes.hidden) {
				return;
			}
			const viewportPosition = this.instance.graphToViewport({
				x: attributes.x,
				y: attributes.y,
			});
			const dx = viewportPosition.x - position.x;
			const dy = viewportPosition.y - position.y;
			const distance = Math.hypot(dx, dy);
			const hitRadius = Math.max(
				14,
				sizeScaler.scaleSize(
					this.instance.getNodeDisplayData(nodeId)?.size ??
						attributes.size,
				) + 8,
			);
			if (
				(attributes.flowTextBox
					? isInsideFlowTextBox(
							position,
							viewportPosition,
							attributes.flowTextBox,
							this.scaleTextBoxSize(1),
							8,
						)
					: distance <= hitRadius) &&
				distance < closestDistance
			) {
				closestNodeId = nodeId;
				closestDistance = distance;
			}
		});
		return closestNodeId;
	}

	fit(options?: { layoutReference?: boolean }): void {
		this.wheel?.cancel();
		const hadTextReference = this.hasTextLayoutReference();
		this.useTextLayoutReference = options?.layoutReference === true;
		this.instance.resize();
		if (
			hadTextReference &&
			!this.hasTextLayoutReference() &&
			!this.hasFlowTitles
		) {
			this.instance.setCustomBBox(null);
			this.instance.scheduleRefresh();
		}
		if (this.spacingBoundsHeld) {
			this.spacingBoundsHeld = false;
			this.clearHeldBounds();
			const previous = this.overviewRadius;
			this.syncOverviewRadius();
			if (previous !== this.overviewRadius)
				this.instance.scheduleRefresh();
		}
		this.syncFlowTitleReference();
		const camera = this.instance.getCamera();
		// An idle reset would bypass indexed hover picking for the first 350 ms.
		if (
			!camera.isAnimated() &&
			camera.hasState({ x: 0.5, y: 0.5, ratio: 1, angle: 0 })
		)
			return;
		void camera.animatedReset({ duration: 350 });
	}

	async prepareExport(
		viewport: ExportViewport,
		scale: number,
	): Promise<void> {
		setSigmaExportResolution(this.instance, scale);
		const camera = this.instance.getCamera();
		camera.minRatio = null;
		camera.maxRatio = null;
		const origin = this.instance.graphToViewport(viewport.center);
		const unit = this.instance.graphToViewport({
			x: viewport.center.x + 1,
			y: viewport.center.y,
		});
		camera.setState({
			ratio:
				camera.getState().ratio *
				Math.hypot(unit.x - origin.x, unit.y - origin.y) *
				viewport.unitsPerPixel,
		});
		const { width, height } = this.instance.getDimensions();
		const projected = this.instance.graphToViewport(viewport.center);
		const target = this.instance.viewportToFramedGraph(projected);
		const middle = this.instance.viewportToFramedGraph({
			x: width / 2,
			y: height / 2,
		});
		camera.setState({
			x: camera.getState().x + target.x - middle.x,
			y: camera.getState().y + target.y - middle.y,
		});
		this.refresh();
	}

	zoomBy(factor: number): void {
		this.wheel?.cancel();
		const camera = this.instance.getCamera();
		if (factor > 1) {
			void camera.animatedZoom({ factor, duration: 180 });
			return;
		}
		void camera.animatedUnzoom({ factor: 1 / factor, duration: 180 });
	}

	getZoomLevel(): number {
		return 100 / this.instance.getCamera().getState().ratio;
	}

	setZoomLevel(level: number, anchor?: GraphPosition): void {
		this.wheel?.cancel();
		if (!Number.isFinite(level) || level <= 0) return;
		const camera = this.instance.getCamera();
		const ratio = 100 / Math.max(25, Math.min(400, level));
		if (!anchor) {
			camera.setState({ ratio });
			return;
		}
		const target = this.instance.viewportToFramedGraph(
			this.instance.graphToViewport(anchor),
		);
		const scale = ratio / camera.ratio;
		camera.setState({
			ratio,
			x: target.x + (camera.x - target.x) * scale,
			y: target.y + (camera.y - target.y) * scale,
		});
	}

	onZoomLevelChange(listener: (level: number) => void): () => void {
		this.zoomLevelListeners.add(listener);
		return () => this.zoomLevelListeners.delete(listener);
	}

	resize(): void {
		this.instance.resize();
		if (!this.spacingBoundsHeld) this.syncOverviewRadius();
		this.syncFlowTitleReference();
		// Sigma's resize() updates canvas dimensions, which clears the drawing
		// buffers. scheduleRefresh() coalesces resize events into one frame and
		// repaints without changing graph coordinates or camera state.
		this.instance.scheduleRefresh({ layoutUnchange: true });
	}

	holdCurrentBounds(): void {
		if (!this.instance.getCustomBBox()) {
			this.instance.setCustomBBox(this.instance.getBBox());
		}
	}

	clearHeldBounds(): void {
		if (
			this.hasFlowTitles ||
			this.hasTextLayoutReference() ||
			this.scene?.extent
		) {
			this.syncFlowTitleReference();
			return;
		}
		// Flow spacing owns its frame until an explicit fit or scene reset.
		if (this.spacingBoundsHeld) return;
		if (this.instance.getCustomBBox()) {
			this.instance.setCustomBBox(null);
			// setCustomBBox only schedules paint; discard the old normalized
			// coordinates before painting the newly unlocked frame.
			this.instance.scheduleRefresh();
		}
	}

	kill(): void {
		this.diagnostics?.destroy();
		this.wheel.dispose();
		this.disposeHoverPicking();
		this.disposePickingTextures();
		this.hoverRefreshCoordinator.dispose();
		this.graph.off('nodeDropped', this.dropSize);
		this.graph.off('cleared', this.clearSizes);
		this.instance.off('beforeRender', this.prepareFrame);
		this.instance.getCamera().off('updated', this.handleCameraUpdated);
		this.zoomLevelListeners.clear();
		this.parallelEdgeLayer.kill();
		this.groupOverlayLayer.kill();
		this.layoutGroupLayer.kill();
		this.instance.kill();
	}

	private emitZoomLevel(): void {
		const level = this.getZoomLevel();
		this.zoomLevelListeners.forEach((listener) => listener(level));
	}

	private raiseHoverLabelLayer(): void {
		const canvases = this.instance.getCanvases();
		const hoverLabels = canvases.hovers;
		const mouse = canvases.mouse;
		if (!hoverLabels || !mouse) return;
		// Sigma normally puts highlighted-node WebGL above hover labels. Centered
		// labels overlap the node, so pinned/hovered labels must sit above it while
		// the mouse canvas remains the top interaction layer.
		mouse.before(hoverLabels);
	}

	private getHoverState() {
		const instance = this.instance as
			Sigma<RuntimeNodeAttributes, RuntimeEdgeAttributes> | undefined;
		return {
			flowBranchFade: this.flowBranchFade,
			flowShortcuts: this.getFlowShortcuts(),
			traceActive: this.graph.getAttribute('traceActive'),
			localHover: this.hoverMode === 'local',
			activeHoverNodeId: this.getActiveHoverNodeId(),
			pinnedNodeId: this.pinnedNodeId,
			selectedNodeId: this.selectedNodeId,
			selectedEdgeId: this.selectedEdgeId,
			hoveredEdgeId: this.hoveredEdgeId,
			hoveredNeighborhood: this.hoveredNeighborhood,
			forceLabels: this.forceLabels,
			forceMotionActive: this.forceMotionActive,
			sizeRatio: instance?.getCamera().ratio ?? 1,
		};
	}

	private getActiveHoverNodeId(): string | undefined {
		return this.pinnedNodeId ?? this.hoveredNodeId;
	}

	private syncGroupFocus(): void {
		const activeNodeId = this.graph.getAttribute('traceActive')
			? undefined
			: (this.pinnedNodeId ??
				(this.hoverMode === 'local' ? this.hoveredNodeId : undefined));
		this.groupOverlayLayer.setFocusedNode(activeNodeId);
		this.layoutGroupLayer.setFocusedNode(activeNodeId);
	}

	private updateHoveredNeighborhood(): void {
		const nodeId = this.getActiveHoverNodeId();
		this.hoveredNeighborhood =
			nodeId &&
			(this.hoverMode === 'local' || this.pinnedNodeId) &&
			this.graph.hasNode(nodeId)
				? immediateNeighborhood(this.graph, nodeId)
				: new Set();
	}

	private scheduleHoverRefresh(): void {
		this.hoverRefreshCoordinator.schedule(this.readHoverRefreshState());
	}

	private applyHoverRefresh(
		previous: SigmaHoverRefreshState,
		next: SigmaHoverRefreshState,
	): void {
		this.syncGroupFocus();
		const { nodeIds, edgeIds } = createSigmaHoverRefreshPlan(
			this.graph,
			this.hoverRefreshIndex,
			previous,
			next,
		);
		if (nodeIds.length === 0 && edgeIds.length === 0) return;
		this.instance.refresh({
			partialGraph: { nodes: nodeIds, edges: edgeIds },
			skipIndexation: true,
			schedule: true,
		});
	}

	private readHoverRefreshState(): SigmaHoverRefreshState {
		return {
			activeNodeId: this.getActiveHoverNodeId(),
			shortcutHoverNodeId:
				this.flowShortcutEdges && this.pinnedNodeId
					? this.hoveredNodeId
					: undefined,
			pinnedNodeId: this.pinnedNodeId,
			neighborhood: this.hoveredNeighborhood,
			localHover: this.hoverMode === 'local',
			edgeId: this.hoveredEdgeId,
		};
	}

	private getCurrentLabelOpacity(): number {
		return calculateLabelOpacity(
			this.fadeDistance,
			this.instance?.getCamera().getState().ratio ?? 1,
		);
	}

	private getRenderedLabelSize(baseSize: number): number {
		const instance = this.instance as
			Sigma<RuntimeNodeAttributes, RuntimeEdgeAttributes> | undefined;
		return getZoomAwareLabelSize(
			baseSize,
			instance
				? (size) =>
						size *
						getPlanarLabelVisualScale(
							100 / instance.getCamera().getState().ratio,
						)
				: undefined,
			this.scaleLabelsWithZoom,
		);
	}

	// Luminance and opacity depend only on the theme, not the label or camera.
	private updateLabelColors(): void {
		this.labelColors = resolveThreeLabelStyle(
			this.palette,
			this.labelTheme,
		);
		this.instance.setSetting('labelColor', {
			color: this.labelColors.textColor,
		});
	}

	private getLabelBackground(): string {
		return this.labelColors.backgroundColor;
	}

	private getLabelColor(): string {
		return this.labelColors.textColor;
	}

	private getLabelWeight(): 'normal' | 'bold' {
		return this.labelBold ? 'bold' : 'normal';
	}

	private getLabelStyle(): 'normal' | 'italic' {
		return this.labelItalic ? 'italic' : 'normal';
	}
}
