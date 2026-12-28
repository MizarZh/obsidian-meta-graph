import { syncFlowShortcutEdges } from '@/ui/workspace/renderer-display-sync';
import { prepareLargeFlowWorker } from '@/layouts/elk-runtime';
import {
	createFlowNodeFootprints,
	createFlowTextBoxFootprints,
} from '@/layouts/flow-node-footprints';
import { syncFlowTextBoxes } from '@/graph/flow-text-box';
import type {
	GraphProjection,
	RendererDebugState,
	WorkspaceState,
} from '@/core/types';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import { serializeRuntimeGraph } from '@/graph/model/runtime-graph-debug';
import {
	readGraphPalette,
	type GraphPalette,
} from '@/graph/styles/graph-styles';
import {
	getModeCapabilities,
	getRendererCapabilities,
	getRendererKind,
	getRendererKindForMode,
	isCube3DRenderer,
	isForce3DRenderer,
	isForceSimulationRenderer,
	isPlanarRenderer,
	setRendererManualLayout,
	setRendererPalette,
	refreshRendererGraphVisibility,
	type GraphRenderer,
	type ForceSimulationRenderer,
} from '@/graph/renderers/renderer-adapter';
import { D3ForceSimulation } from '@/layouts/d3-force-simulation';
import {
	applyStableLayout as applyStableRuntimeLayout,
	hydrateManualLayoutPositions,
	type LayoutSnapshot,
} from '@/layouts/stable-layout';
import { createChartGroupByNode } from '@/query/group-ownership';
import {
	getNetworkLayout,
	getFlowLayout,
	hasFlowTextNodes,
	getFlowBranchFade,
	isFlowSimplified,
	getPlanarParallelEdgeStyle,
	isStableNetworkEnabled,
	getWorkspaceGraphForceSettings,
} from '@/ui/workspace/graph-settings';
import { createWorkspaceGraphRenderer } from '@/ui/workspace/renderer-factory';
import {
	createWorkspaceRuntimeGraph,
	prepareWorkspaceRuntimeGraphVisibilityIndex,
	syncWorkspaceRuntimeGraphVisibility,
} from '@/ui/workspace/runtime-graph';
import { createCubeRendererManualLayout } from '@/workspace/state/manual-layout/cube-layout';

export interface WorkspaceRendererLifecycleOptions {
	readState(): WorkspaceState;
	/** Optional canonical projection, before view-only timeline filtering. */
	readLayoutProjection?(): GraphProjection | undefined;
	readCanvas(): HTMLDivElement | undefined;
	readLayoutSnapshot(): LayoutSnapshot;
	readContainerSize(): { width: number; height: number };
	waitForCanvasSize(): Promise<boolean>;
	bindEvents(renderer: GraphRenderer): () => void;
	syncRendererGroups(): void;
	setRendererDebugState(state: RendererDebugState): void;
	shouldCaptureRuntimeDebug?(): boolean;
	setFlowRelationConflictCount?(count: number): void;
	setRenderPending?(pending: boolean): void;
	setZoomLevel?(level: number): void;
	readHoveredNodeId?(): string | undefined;
	isLargeVaultModeActive?(): boolean;
	yieldToMainThread?(): Promise<void>;
	recordPerformance?(
		name: string,
		durationMs: number,
		details?: Record<string, number | string | boolean>,
	): void;
}

interface RendererLifetimeToken {
	adopted: boolean;
	invalidated: boolean;
}

export class WorkspaceRendererLifecycle {
	private currentRenderer: GraphRenderer | undefined;
	private currentChartId?: string;
	private requestedChartId?: string;
	private currentRendererMode?: WorkspaceState['mode'];
	private rendererHost: HTMLDivElement | undefined;
	private canvasPalette?: {
		canvas: HTMLDivElement;
		ownerDocument: Document;
		colors: GraphPalette;
	};
	private unbindEvents: (() => void) | undefined;
	private unbindZoomLevel: (() => void) | undefined;
	private renderVersion = 0;
	private rendererLifetime?: RendererLifetimeToken;
	private forceLayoutSimulation: D3ForceSimulation | undefined;

	constructor(private readonly options: WorkspaceRendererLifecycleOptions) {}

	get renderer(): GraphRenderer | undefined {
		return this.currentRenderer;
	}

	get generation(): number {
		return this.renderVersion;
	}

	resize(): void {
		this.currentRenderer?.resize();
	}

	fit(): void {
		this.currentRenderer?.fit();
	}

	zoomIn(): void {
		if (!this.currentRenderer) return;
		const current = this.currentRenderer.getZoomLevel();
		const target = Math.min(400, current + 10);
		this.currentRenderer.zoomBy(target / current);
	}

	zoomOut(): void {
		if (!this.currentRenderer) return;
		const current = this.currentRenderer.getZoomLevel();
		const target = Math.max(25, current - 10);
		this.currentRenderer.zoomBy(target / current);
	}

	setZoomLevel(level: number): void {
		this.currentRenderer?.setZoomLevel(level);
	}

	focusNode(nodeId: string): void {
		this.currentRenderer?.focusNode(nodeId);
	}

	setSelected(nodeId?: string): void {
		this.currentRenderer?.setSelected(nodeId);
	}

	setSelection(nodeId?: string, edgeId?: string, groupId?: string): void {
		const renderer = this.currentRenderer;
		if (!renderer) return;
		renderer.setSelected(nodeId);
		const capabilities = getRendererCapabilities(renderer);
		if (capabilities.kind === 'force-3d') return;
		if (capabilities.kind === 'cube-3d') {
			if (!isCube3DRenderer(renderer)) return;
			renderer.setSelectedGroup(groupId);
			return;
		}
		if (!isPlanarRenderer(renderer)) return;
		renderer.setSelectedEdge(edgeId);
		renderer.setSelectedGroup(groupId);
	}

	setHovered(nodeId?: string): void {
		this.currentRenderer?.setHovered(nodeId);
	}

	togglePinnedHover(nodeId: string): void {
		this.currentRenderer?.togglePinnedHover(nodeId);
	}

	clearPinnedHover(): void {
		this.currentRenderer?.clearPinnedHover();
	}

	publishDebugState(): void {
		const state = this.options.readState();
		const renderer = this.currentRenderer;
		this.options.setRendererDebugState(
			renderer
				? {
						status: 'rendered',
						mode: state.mode,
						container: this.options.readContainerSize(),
						runtimeGraph: serializeRuntimeGraph(
							renderer.runtimeGraph,
						),
					}
				: { status: 'idle' },
		);
	}

	refreshPalette(): void {
		this.canvasPalette = undefined;
		const canvas = this.options.readCanvas();
		if (this.currentRenderer && canvas) {
			setRendererPalette(this.currentRenderer, this.readPalette(canvas));
		}
	}

	private readPalette(
		canvas: HTMLDivElement,
		chartSwitch = false,
	): GraphPalette {
		// A chart switch updates the toolbar in the same frame. Probing CSS
		// here would force the browser to lay it out synchronously.
		const cached = this.canvasPalette;
		if (
			chartSwitch &&
			this.currentRenderer &&
			cached?.canvas === canvas &&
			cached.ownerDocument === canvas.ownerDocument
		)
			return cached.colors;
		const colors = readGraphPalette(canvas);
		this.canvasPalette = {
			canvas,
			ownerDocument: canvas.ownerDocument,
			colors,
		};
		return colors;
	}

	handleForceLayoutToggle(enableForceLayout: boolean): void {
		if (!this.currentRenderer) {
			return;
		}
		if (isForce3DRenderer(this.currentRenderer)) {
			this.currentRenderer.setEnableForceLayout(enableForceLayout);
		}
		this.unbindEvents?.();
		this.unbindEvents = this.options.bindEvents(this.currentRenderer);
		this.stopForceLayoutSimulation();
		if (enableForceLayout) this.restartExternal2DForceLayoutIfNeeded();
	}

	restartExternal2DForceLayoutIfNeeded(): void {
		const state = this.options.readState();
		if (
			getModeCapabilities(state.mode).usesExternal2DForceSimulation &&
			state.enableForceLayout &&
			this.currentRenderer &&
			isForceSimulationRenderer(this.currentRenderer)
		) {
			this.stopForceLayoutSimulation();
			this.getOrCreateForceLayoutSimulation(this.currentRenderer).start();
		}
	}

	getOrCreateForceLayoutSimulation(
		targetRenderer: ForceSimulationRenderer,
	): D3ForceSimulation {
		if (!this.forceLayoutSimulation) {
			const state = this.options.readState();
			const positions = this.options.readLayoutSnapshot().positions;
			this.forceLayoutSimulation = new D3ForceSimulation(
				targetRenderer.runtimeGraph,
				targetRenderer,
				state.graphSpacing,
				getWorkspaceGraphForceSettings(state),
				createWorkspaceGroupByNode(state),
				(nodeId, position) => {
					positions.set(nodeId, position);
				},
				this.options.readCanvas()?.ownerDocument.defaultView ?? window,
			);
		}
		return this.forceLayoutSimulation;
	}

	getForceLayoutSimulation(): D3ForceSimulation | undefined {
		return this.forceLayoutSimulation;
	}

	beginGroupForceDrag(nodeIds: Iterable<string>): void {
		const state = this.options.readState();
		const renderer = this.currentRenderer;
		if (
			state.mode !== 'graph' ||
			!state.enableForceLayout ||
			!renderer ||
			!isForceSimulationRenderer(renderer) ||
			!isPlanarRenderer(renderer)
		)
			return;
		const positions = new Map<string, { x: number; y: number }>();
		for (const id of nodeIds) {
			const position = renderer.getNodePosition(id);
			if (position) positions.set(id, position);
		}
		this.getOrCreateForceLayoutSimulation(renderer).beginGroupDrag(
			positions,
		);
	}

	stopForceLayoutSimulation(): void {
		this.forceLayoutSimulation?.stop();
		this.forceLayoutSimulation = undefined;
		this.currentRenderer?.clearHeldBounds();
	}

	async rebuild(
		fitAfterRender = false,
		forceLayout = false,
		preserveViewportScale = false,
	): Promise<void> {
		this.stopForceLayoutSimulation();
		const version = ++this.renderVersion;
		this.options.setRenderPending?.(true);
		try {
			await this.rebuildVersion(
				version,
				fitAfterRender,
				forceLayout,
				preserveViewportScale,
			);
		} finally {
			if (version === this.renderVersion) {
				this.options.setRenderPending?.(false);
			}
		}
	}

	private async rebuildVersion(
		version: number,
		fitAfterRender: boolean,
		forceLayout: boolean,
		preserveViewportScale: boolean,
	): Promise<void> {
		const rebuildStartedAt = performance.now();
		const initialState = this.options.readState();
		const chartSwitch =
			this.requestedChartId !== undefined &&
			this.requestedChartId !== initialState.activeChartId;
		this.requestedChartId = initialState.activeChartId;
		const canvas = this.options.readCanvas();

		if (
			!initialState.projection ||
			!canRenderProjection(initialState) ||
			!canvas
		) {
			this.clearRenderer();
			this.setDebugState(() => ({ status: 'idle' }));
			return;
		}
		if (
			!this.currentRenderer &&
			initialState.mode === 'flow' &&
			getFlowLayout(initialState) !== 'stable-layered'
		) {
			prepareLargeFlowWorker(
				initialState.projection.nodes.length,
				initialState.projection.edges.length,
				initialState.grouping.groups.length > 0,
			);
		}
		const initialRendererKind = getRendererKindForMode(
			initialState.mode,
			initialState.renderer,
		);
		if (this.rendererRequiresReplacement(initialRendererKind)) {
			this.clearRenderer();
		}

		this.setDebugState(() => ({
			status: 'waiting-for-size',
			mode: initialState.mode,
			container: this.options.readContainerSize(),
		}));
		const hasSize = await this.options.waitForCanvasSize();
		if (!hasSize || version !== this.renderVersion) {
			if (!hasSize) {
				throw new Error(
					'The renderer container has zero width or height after waiting for layout.',
				);
			}
			return;
		}

		const state = this.options.readState();
		if (!state.projection || !canRenderProjection(state)) {
			this.clearRenderer();
			this.setDebugState(() => ({ status: 'idle' }));
			return;
		}

		const palette = this.readPalette(canvas, chartSwitch);
		const layoutSnapshot = this.options.readLayoutSnapshot();
		hydrateManualLayoutPositions(
			layoutSnapshot,
			state.mode,
			state.manualLayout,
		);
		const positions = layoutSnapshot.positions;
		const coldNetwork =
			!this.currentRenderer &&
			!positions.size &&
			isInteractiveNetwork(state) &&
			!state.timeline.enabled &&
			!canvas.ownerDocument.defaultView?.matchMedia?.(
				'(prefers-reduced-motion: reduce)',
			).matches;
		await this.options.yieldToMainThread?.();
		if (version !== this.renderVersion) return;
		const runtimeGraphStartedAt = performance.now();
		const graph = createWorkspaceRuntimeGraph(
			this.options.readLayoutProjection?.() ?? state.projection,
			positions,
			state,
			palette,
		);
		this.options.recordPerformance?.(
			'render.runtimeGraph',
			performance.now() - runtimeGraphStartedAt,
			{ nodeCount: graph.order, edgeCount: graph.size },
		);
		const newNodeIds = graph
			.nodes()
			.filter((nodeId) => !positions.has(nodeId));
		const groupByNode = createWorkspaceGroupByNode(state);
		this.setDebugState(() => ({
			status: 'layout',
			mode: state.mode,
			container: this.options.readContainerSize(),
			runtimeGraph: serializeRuntimeGraph(graph),
		}));
		// Avoid a seed circle or straight chords before routed layouts finish.
		// Mounting Sigma early would also index every intermediate graph edit.
		let progressiveFirstRender = false;
		if (
			!this.currentRenderer &&
			(state.mode === 'free' ||
				state.mode === 'graph-3d' ||
				state.mode === 'cube') &&
			!state.timeline.enabled &&
			(this.options.isLargeVaultModeActive?.() ?? false) &&
			graph.order >= 200
		) {
			const progressiveRenderer = await this.createRendererInHost({
				graph,
				container: canvas,
				palette,
				state,
				isStale: () => version !== this.renderVersion,
				edgeRoutes: layoutSnapshot.edgeRoutes,
			});
			if (progressiveRenderer && version === this.renderVersion) {
				this.currentRenderer = progressiveRenderer;
				this.currentRendererMode = state.mode;
				this.unbindEvents =
					this.options.bindEvents(progressiveRenderer);
				this.setSelection(
					state.selectedNodeId,
					state.selectedEdgeId,
					state.selectedGroupId,
				);
				progressiveRenderer.setHovered(this.readHoveredNodeId(state));
				progressiveRenderer.fit();
				progressiveFirstRender = true;
			}
		}
		await this.options.yieldToMainThread?.();
		if (version !== this.renderVersion) return;
		const layoutStartedAt = performance.now();
		if (hasFlowTextNodes(state))
			syncFlowTextBoxes(
				graph,
				state,
				this.options.readCanvas()?.ownerDocument,
			);
		let flowTitleTextWidths;
		let flowNodeFootprints = hasFlowTextNodes(state)
			? createFlowTextBoxFootprints(graph)
			: undefined;
		const flowLayout = getFlowLayout(state);
		if (
			state.mode === 'flow' &&
			(forceLayout ||
				!positions.size ||
				flowLayout === 'elk-interactive' ||
				flowLayout === 'stable-layered')
		) {
			const context = canvas.ownerDocument
				.createElement('canvas')
				.getContext?.('2d');
			if (context) {
				const family =
					canvas.ownerDocument.defaultView?.getComputedStyle(canvas)
						.fontFamily || 'sans-serif';
				if (
					!flowNodeFootprints &&
					(state.forceLabels || state.labelDensity > 0)
				) {
					context.font = `${state.labelItalic ? 'italic ' : ''}${state.labelBold ? '600' : '400'} ${state.labelSize}px ${family}`;
					flowNodeFootprints = createFlowNodeFootprints(
						graph,
						state.labelSize,
						state.labelOffset,
						(text) => context.measureText(text).width,
						state.labelPosition,
						state.scaleLabelsWithZoom,
						true,
						state.labelMaxWidth,
					);
				}
				context.font = `600 12px ${family}`;
				flowTitleTextWidths = new Map(
					state.grouping.groups.map((group) => [
						group.id,
						context.measureText(group.name).width,
					]),
				);
			}
		}
		const layoutResult = await applyStableRuntimeLayout(
			graph,
			layoutSnapshot,
			newNodeIds,
			{
				chartSwitch:
					chartSwitch &&
					initialState.activeChartId === state.activeChartId,
				enableForceLayout: state.enableForceLayout,
				mode: state.mode,
				stableLayout: isStableNetworkEnabled(state),
				networkLayout: getNetworkLayout(state),
				flowLayout,
				// A deliberate re-layout of the displayed chart must reach ELK.
				// Opening another view or switching charts can reuse its exact input.
				bypassFlowCache:
					forceLayout &&
					!chartSwitch &&
					this.currentChartId === state.activeChartId &&
					!!this.currentRenderer,
				yieldControl: () => {
					const host = canvas?.ownerDocument.defaultView ?? window;
					const scheduler = (
						host as Window & {
							scheduler?: { yield?: () => Promise<void> };
						}
					).scheduler;
					return (
						scheduler?.yield?.() ??
						new Promise<void>((resolve) =>
							host.setTimeout(resolve, 0),
						)
					);
				},
				forceLayout,
				graphSpacing: state.graphSpacing,
				graphForceSettings: getWorkspaceGraphForceSettings(state),
				flowEdgeStyle: state.flowEdgeStyle,
				flowDirection: state.flowDirection,
				flowRelationRules: state.flowRelationRules,
				flowLayerSpacing: state.flowLayerSpacing,
				flowLaneSpacing: state.flowLaneSpacing,
				flowCornerRadius: state.flowCornerRadius,
				flowTitleTextWidths,
				...(flowNodeFootprints ? { flowNodeFootprints } : {}),
				arcSpacing: state.arcSpacing,
				arcDirection: state.arcDirection,
				arcLabelAngle: state.arcLabelAngle,
				nodeSort: state.nodeSort,
				nodeSortDirection: state.nodeSortDirection,
				groups: state.grouping.groups,
				groupByNode,
				useLayoutWorker:
					this.options.isLargeVaultModeActive?.() ?? false,
				isStale: () => version !== this.renderVersion,
			},
		);
		this.options.recordPerformance?.(
			'render.layout',
			performance.now() - layoutStartedAt,
			{
				mode: state.mode,
				nodeCount: graph.order,
				edgeCount: graph.size,
				restored: layoutResult === 'restored',
			},
		);
		if (version !== this.renderVersion) {
			return;
		}
		prepareWorkspaceRuntimeGraphVisibilityIndex(graph);
		await this.options.yieldToMainThread?.();
		if (version !== this.renderVersion) return;
		this.options.setFlowRelationConflictCount?.(
			state.mode === 'flow'
				? (layoutSnapshot.flowRelationConflictCount ?? 0)
				: 0,
		);

		const rendererKind = getRendererKindForMode(state.mode, state.renderer);
		// Layout uses the complete graph; rendering uses the latest view range.
		if (this.options.readLayoutProjection) {
			const projection = this.options.readState().projection;
			if (projection)
				syncWorkspaceRuntimeGraphVisibility(graph, projection);
		}
		if (this.rendererRequiresReplacement(rendererKind)) {
			this.clearRenderer();
		}

		const firstRender = !this.currentRenderer || progressiveFirstRender;
		// Compare before setGraph replaces the displayed topology. Snapshot
		// positions also retain removed nodes, so they cannot detect re-entry.
		const interactive = isInteractiveNetwork(state);
		const changedNodes =
			interactive &&
			this.currentRenderer &&
			!progressiveFirstRender &&
			this.currentRendererMode === state.mode &&
			this.currentChartId === state.activeChartId &&
			!forceLayout
				? changedNetworkNodes(this.currentRenderer.runtimeGraph, graph)
				: undefined;
		const startNetworkMotion =
			interactive &&
			layoutResult !== 'restored' &&
			(!changedNodes || changedNodes.size > 0);
		const rendererStartedAt = performance.now();
		if (this.currentRenderer) {
			this.unbindEvents?.();
			this.stopForceLayoutSimulation();
			// A theme change can arrive while an asynchronous layout runs.
			setRendererPalette(
				this.currentRenderer,
				this.canvasPalette?.colors ?? palette,
			);
			setRendererManualLayout(
				this.currentRenderer,
				state.mode === 'cube'
					? createCubeRendererManualLayout(
							state.charts.find(
								(chart) => chart.id === state.activeChartId,
							)?.layout ?? {
								engine: 'cube-3d',
								spacing: 1,
								manual: state.manualLayout,
							},
							state.grouping,
						)
					: state.manualLayout,
			);
			if (isPlanarRenderer(this.currentRenderer)) {
				if (this.currentChartId !== state.activeChartId)
					this.currentRenderer.clearPinnedHover();
				this.currentRenderer.setLayoutEdgeRoutes?.(
					layoutSnapshot.edgeRoutes,
				);
				this.currentRenderer.setGraph(graph, {
					preserveViewportScale,
					parallelEdgeStyle: getPlanarParallelEdgeStyle(
						this.options.readState(),
					),
				});
			} else {
				this.currentRenderer.setGraph(graph);
			}
			this.currentRendererMode = state.mode;
			this.unbindEvents = this.options.bindEvents(this.currentRenderer);
		} else {
			const nextRenderer = await this.createRendererInHost({
				graph,
				container: canvas,
				palette,
				state,
				isStale: () => version !== this.renderVersion,
				edgeRoutes: layoutSnapshot.edgeRoutes,
			});
			if (!nextRenderer) {
				return;
			}
			this.currentRenderer = nextRenderer;
			this.currentRendererMode = state.mode;
			this.unbindEvents = this.options.bindEvents(nextRenderer);
		}
		this.currentChartId = state.activeChartId;
		this.options.recordPerformance?.(
			'render.apply',
			performance.now() - rendererStartedAt,
			{ renderer: rendererKind, firstRender },
		);

		// A range may change while asynchronous renderer creation is pending.
		if (this.options.readLayoutProjection) {
			const projection = this.options.readState().projection;
			if (projection) {
				const changes = syncWorkspaceRuntimeGraphVisibility(
					graph,
					projection,
				);
				if (changes.nodeIds.length || changes.edgeIds.length)
					refreshRendererGraphVisibility(
						this.currentRenderer,
						changes,
					);
			}
		}
		const displayState = this.options.readState();
		if (isPlanarRenderer(this.currentRenderer))
			this.currentRenderer.setFlowBranchFade?.(
				getFlowBranchFade(displayState),
			);
		if (isFlowSimplified(displayState))
			syncFlowShortcutEdges(
				this.currentRenderer,
				displayState.connectionFieldSpecs,
			);
		if (firstRender) this.currentRenderer.resize();
		this.options.syncRendererGroups();
		this.bindZoomLevel(this.currentRenderer);
		this.setSelection(
			displayState.selectedNodeId,
			displayState.selectedEdgeId,
			displayState.selectedGroupId,
		);
		this.currentRenderer.setHovered(this.readHoveredNodeId(displayState));
		if (
			firstRender ||
			fitAfterRender ||
			(forceLayout && !preserveViewportScale && hasFlowTextNodes(state))
		) {
			if (
				isPlanarRenderer(this.currentRenderer) &&
				hasFlowTextNodes(state)
			)
				this.currentRenderer.fit({ layoutReference: true });
			else this.currentRenderer.fit();
		}
		// The simulation captures viewport bounds, so fit before starting it.
		if (startNetworkMotion && version === this.renderVersion) {
			const latest = this.options.readState();
			if (
				latest.activeChartId === state.activeChartId &&
				isInteractiveNetwork(latest) &&
				isForceSimulationRenderer(this.currentRenderer)
			) {
				const simulation = this.getOrCreateForceLayoutSimulation(
					this.currentRenderer,
				);
				if (coldNetwork) simulation.start(undefined, true);
				else simulation.start(changedNodes);
			}
		}
		this.setDebugState(() => ({
			status: 'rendered',
			mode: state.mode,
			container: this.options.readContainerSize(),
			runtimeGraph: serializeRuntimeGraph(graph),
		}));
		this.options.recordPerformance?.(
			'render.total',
			performance.now() - rebuildStartedAt,
			{
				mode: state.mode,
				nodeCount: graph.order,
				edgeCount: graph.size,
				restored: layoutResult === 'restored',
			},
		);
	}

	dispose(): void {
		this.renderVersion += 1;
		this.options.setRenderPending?.(false);
		this.clearRenderer();
	}

	private clearRenderer(): void {
		if (this.rendererLifetime) {
			this.rendererLifetime.invalidated = true;
			this.rendererLifetime = undefined;
		}
		this.unbindZoomLevel?.();
		this.unbindZoomLevel = undefined;
		this.unbindEvents?.();
		this.unbindEvents = undefined;
		this.stopForceLayoutSimulation();
		try {
			this.currentRenderer?.kill();
		} finally {
			this.currentRenderer = undefined;
			this.canvasPalette = undefined;
			this.currentRendererMode = undefined;
			this.currentChartId = undefined;
			this.rendererHost?.remove();
			this.rendererHost = undefined;
		}
	}

	private rendererRequiresReplacement(
		nextKind: ReturnType<typeof getRendererKindForMode>,
	): boolean {
		return (
			!!this.currentRenderer &&
			getRendererKind(this.currentRenderer) !== nextKind
		);
	}

	private async createRendererInHost(options: {
		graph: RuntimeGraph;
		container: HTMLDivElement;
		palette: GraphPalette;
		state: WorkspaceState;
		isStale: () => boolean;
		edgeRoutes?: LayoutSnapshot['edgeRoutes'];
	}): Promise<GraphRenderer | undefined> {
		const requestIsStale = options.isStale;
		const lifetime: RendererLifetimeToken = {
			adopted: false,
			invalidated: false,
		};
		const host = options.container.ownerDocument.createElement('div');
		host.className = 'knowledge-workspace-renderer-host';
		Object.assign(host.style, {
			position: 'absolute',
			inset: '0',
			overflow: 'hidden',
		});
		options.container.appendChild(host);

		let renderer: GraphRenderer | undefined;
		try {
			renderer = await createWorkspaceGraphRenderer({
				...options,
				container: host,
				isStale: () =>
					lifetime.invalidated ||
					(!lifetime.adopted && requestIsStale()),
			});
		} catch (error) {
			lifetime.invalidated = true;
			host.remove();
			throw error;
		}
		if (!renderer || requestIsStale()) {
			lifetime.invalidated = true;
			renderer?.kill();
			host.remove();
			return undefined;
		}
		lifetime.adopted = true;
		this.rendererLifetime = lifetime;
		this.rendererHost = host;
		return renderer;
	}

	private bindZoomLevel(renderer: GraphRenderer): void {
		this.unbindZoomLevel?.();
		this.unbindZoomLevel = renderer.onZoomLevelChange((level) =>
			this.options.setZoomLevel?.(level),
		);
		this.options.setZoomLevel?.(renderer.getZoomLevel());
	}

	private readHoveredNodeId(state: WorkspaceState): string | undefined {
		const hoveredNodeId = this.options.readHoveredNodeId
			? this.options.readHoveredNodeId()
			: state.hoveredNodeId;
		return hoveredNodeId &&
			this.currentRenderer?.runtimeGraph.hasNode(hoveredNodeId)
			? hoveredNodeId
			: undefined;
	}

	private setDebugState(createState: () => RendererDebugState): void {
		if (this.options.shouldCaptureRuntimeDebug?.() === false) {
			return;
		}
		this.options.setRendererDebugState(createState());
	}
}

function isInteractiveNetwork(state: WorkspaceState): boolean {
	return (
		state.mode === 'graph' &&
		state.enableForceLayout &&
		getModeCapabilities(state.mode).usesExternal2DForceSimulation &&
		getNetworkLayout(state) === 'force-atlas' &&
		!isStableNetworkEnabled(state)
	);
}

// Only warm affected neighborhoods for an incremental change. Removed
// edges contribute their surviving endpoints so those nodes can relax.
function changedNetworkNodes(
	previous: RuntimeGraph,
	next: RuntimeGraph,
): Set<string> {
	const changed = new Set<string>();
	next.forEachNode((id) => {
		if (!previous.hasNode(id)) changed.add(id);
	});
	const collect = (from: RuntimeGraph, to: RuntimeGraph) => {
		from.forEachEdge((id, _edge, source, target) => {
			if (
				to.hasEdge(id) &&
				to.source(id) === source &&
				to.target(id) === target
			)
				return;
			if (next.hasNode(source)) changed.add(source);
			if (next.hasNode(target)) changed.add(target);
		});
	};
	collect(previous, next);
	collect(next, previous);
	return changed;
}

function canRenderProjection(state: WorkspaceState): boolean {
	return Boolean(state.projection?.nodes.length) || state.mode === 'cube';
}

export function createWorkspaceGroupByNode(
	state: WorkspaceState,
): Map<string, string> {
	return createChartGroupByNode(
		state.projection?.nodes ?? [],
		state.grouping,
	);
}
