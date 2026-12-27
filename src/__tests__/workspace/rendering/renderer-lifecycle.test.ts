import Graph from 'graphology';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceState } from '@/core/types';
import {
	getModeCapabilities,
	getRendererKind,
	getRendererKindForMode,
	setRendererPalette,
	type GraphRenderer,
} from '@/graph/renderers/renderer-adapter';
import {
	applyStableLayout,
	type LayoutSnapshot,
} from '@/layouts/stable-layout';
import { D3ForceSimulation } from '@/layouts/d3-force-simulation';
import { serializeRuntimeGraph } from '@/graph/model/runtime-graph-debug';
import { WorkspaceRendererLifecycle } from '@/ui/workspace/renderer-lifecycle';
import { createWorkspaceState } from '@/workspace/state/workspace-state';
import {
	createWorkspaceRuntimeGraph,
	syncWorkspaceRuntimeGraphVisibility,
} from '@/ui/workspace/runtime-graph';
import { createWorkspaceGraphRenderer } from '@/ui/workspace/renderer-factory';
import { readGraphPalette } from '@/graph/styles/graph-styles';

vi.mock('@/graph/renderers/renderer-adapter', () => ({
	getModeCapabilities: vi.fn(() => ({
		rendererKind: 'sigma',
		usesExternal2DForceSimulation: false,
		supportsFreeNodeDrag: false,
		supportsGroups: false,
		supportsManualGroups: false,
	})),
	getRendererKind: vi.fn(() => 'sigma'),
	getRendererKindForMode: vi.fn(() => 'sigma'),
	getRendererCapabilities: vi.fn(() => ({
		kind: 'sigma',
		supportsGroupOverlay: true,
		supportsLayoutGroupGeometry: true,
		supportsManualLayout: false,
		supportsEdgePicking: true,
		supportsNodeDragging: true,
		supportsConnectionMoveScheduling: false,
		supportsExternal2DForceSimulation: true,
	})),
	isCube3DRenderer: vi.fn(() => false),
	isForce3DRenderer: vi.fn(() => false),
	isForceSimulationRenderer: vi.fn(() => true),
	isPlanarRenderer: vi.fn(() => true),
	setRendererManualLayout: vi.fn(),
	setRendererPalette: vi.fn(),
}));

vi.mock('@/graph/styles/graph-styles', () => ({
	readGraphPalette: vi.fn(() => ({
		node: '#ffffff',
		nodeBorder: '#000000',
		edge: '#999999',
		text: '#111111',
		accent: '#ff0000',
	})),
}));

vi.mock('@/graph/model/runtime-graph-debug', () => ({
	serializeRuntimeGraph: vi.fn(() => ({
		nodeCount: 1,
		edgeCount: 0,
		nodes: [],
		edges: [],
	})),
}));

vi.mock('@/layouts/stable-layout', () => ({
	hydrateManualLayoutPositions: vi.fn(),
	applyStableLayout: vi.fn(async () => undefined),
}));

vi.mock('@/layouts/d3-force-simulation', () => ({
	D3ForceSimulation: vi.fn(() => ({
		start: vi.fn(),
		stop: vi.fn(),
	})),
}));

vi.mock('@/ui/workspace/runtime-graph', () => ({
	createWorkspaceRuntimeGraph: vi.fn(),
	prepareWorkspaceRuntimeGraphVisibilityIndex: vi.fn(),
	syncWorkspaceRuntimeGraphVisibility: vi.fn(() => ({
		nodeIds: [],
		edgeIds: [],
	})),
}));

vi.mock('@/ui/workspace/renderer-factory', () => ({
	createWorkspaceGraphRenderer: vi.fn(),
}));

function createRenderer(): GraphRenderer {
	return {
		runtimeGraph: { hasNode: vi.fn(() => true) },
		instance: { refresh: vi.fn() },
		setGraph: vi.fn(),
		setSelected: vi.fn(),
		setSelectedEdge: vi.fn(),
		setSelectedGroup: vi.fn(),
		setHovered: vi.fn(),
		fit: vi.fn(),
		zoomBy: vi.fn(),
		getZoomLevel: vi.fn(() => 100),
		setZoomLevel: vi.fn(),
		onZoomLevelChange: vi.fn(() => vi.fn()),
		kill: vi.fn(),
		resize: vi.fn(),
		focusNode: vi.fn(),
		clearHeldBounds: vi.fn(),
		clearPinnedHover: vi.fn(),
	} as unknown as GraphRenderer;
}

function createState(): WorkspaceState {
	return {
		...createWorkspaceState(100),
		projection: {
			nodes: [
				{
					id: 'a',
					path: 'a.md',
					title: 'A',
					folder: '',
					domains: [],
					tags: [],
				},
			],
			edges: [],
			rootIds: new Set<string>(),
		},
	};
}

function createLayoutSnapshot(): LayoutSnapshot {
	return {
		positions: new Map(),
		edgeIds: new Set(),
		orthogonalRoutes: new Map(),
		groupGeometries: [],
	};
}

function createTestCanvas(
	context?: Pick<CanvasRenderingContext2D, 'font'> & {
		measureText: (text: string) => { width: number };
	},
): HTMLDivElement {
	const children: Array<
		HTMLDivElement & { remove: ReturnType<typeof vi.fn> }
	> = [];
	const container = {
		children,
		style: { position: '' },
		getBoundingClientRect: () => ({ width: 800, height: 600 }),
		ownerDocument: {
			createElement: (tag: string) => {
				if (tag === 'canvas' && context)
					return { getContext: () => context };
				const host = {
					className: '',
					isConnected: false,
					style: {},
					remove: vi.fn(() => {
						const index = children.indexOf(host as never);
						if (index >= 0) children.splice(index, 1);
						host.isConnected = false;
					}),
				};
				return host;
			},
		},
		appendChild: vi.fn((host: HTMLDivElement) => {
			children.push(host as never);
			(host as unknown as { isConnected: boolean }).isConnected = true;
			return host;
		}),
	};
	return container as unknown as HTMLDivElement;
}

describe('WorkspaceRendererLifecycle', () => {
	it('lays out the canonical projection and catches timeline changes during async creation', async () => {
		vi.clearAllMocks();
		const canonical = createState();
		let state = {
			...canonical,
			timeline: { ...canonical.timeline, enabled: true },
			projection: {
				...canonical.projection!,
				hiddenNodeIds: new Set(['a']),
			},
		};
		const renderer = createRenderer();
		vi.mocked(createWorkspaceRuntimeGraph).mockReturnValue({
			nodes: () => ['a'],
		} as never);
		vi.mocked(createWorkspaceGraphRenderer).mockImplementationOnce(
			async () => {
				state = {
					...state,
					selectedNodeId: 'a',
					projection: {
						...state.projection,
						hiddenNodeIds: new Set(),
					},
				};
				return renderer;
			},
		);
		const lifecycle = new WorkspaceRendererLifecycle({
			readState: () => state,
			readLayoutProjection: () => canonical.projection,
			readCanvas: () => createTestCanvas(),
			readLayoutSnapshot: createLayoutSnapshot,
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize: async () => true,
			bindEvents: () => vi.fn(),
			syncRendererGroups: vi.fn(),
			setRendererDebugState: vi.fn(),
		});
		await lifecycle.rebuild();
		expect(vi.mocked(createWorkspaceRuntimeGraph).mock.calls[0]?.[0]).toBe(
			canonical.projection,
		);
		expect(
			vi.mocked(syncWorkspaceRuntimeGraphVisibility).mock.calls[0]?.[1]
				.hiddenNodeIds,
		).toEqual(new Set(['a']));
		expect(
			vi
				.mocked(syncWorkspaceRuntimeGraphVisibility)
				.mock.calls.at(-1)?.[1],
		).toBe(state.projection);
		expect(renderer.setSelected).toHaveBeenLastCalledWith('a');
		lifecycle.dispose();
	});

	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(getModeCapabilities).mockReturnValue({
			rendererKind: 'sigma',
			usesExternal2DForceSimulation: false,
			supportsFreeNodeDrag: false,
			supportsGroups: false,
			supportsManualGroups: false,
		});
		vi.mocked(createWorkspaceRuntimeGraph).mockReturnValue({
			nodes: () => ['a'],
		} as never);
		vi.mocked(applyStableLayout).mockResolvedValue(undefined);
	});

	it('zooms current renderer in and out with fixed steps', async () => {
		const renderer = createRenderer();
		vi.mocked(createWorkspaceGraphRenderer).mockResolvedValue(renderer);
		const lifecycle = new WorkspaceRendererLifecycle({
			readState: createState,
			readCanvas: () => createTestCanvas(),
			readLayoutSnapshot: createLayoutSnapshot,
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize: async () => true,
			bindEvents: () => vi.fn(),
			syncRendererGroups: vi.fn(),
			setRendererDebugState: vi.fn(),
		});

		await lifecycle.rebuild();
		lifecycle.zoomIn();
		lifecycle.zoomOut();
		lifecycle.setZoomLevel(175);

		expect(renderer.zoomBy).toHaveBeenNthCalledWith(1, 1.1);
		expect(renderer.zoomBy).toHaveBeenNthCalledWith(2, 0.9);
		expect(renderer.setZoomLevel).toHaveBeenCalledWith(175);
	});

	it('measures ungrouped Flow labels on first layout and explicit refresh only', async () => {
		const state = createState();
		state.mode = 'flow';
		state.forceLabels = true;
		state.labelPosition = 'right';
		state.labelSize = 20;
		state.labelMaxWidth = 0;
		const snapshot = createLayoutSnapshot();
		const measureText = vi.fn((text: string) => ({
			width: text.length * 20,
		}));
		const context = { font: '', measureText };
		const canvas = createTestCanvas(context);
		vi.mocked(createWorkspaceRuntimeGraph).mockReturnValue({
			nodes: () => ['a'],
			forEachNode: (visit: (id: string, attributes: object) => void) =>
				visit('a', { label: '标题文字很长需要测量全部内容', size: 6 }),
		} as never);
		vi.mocked(createWorkspaceGraphRenderer).mockResolvedValue(
			createRenderer(),
		);
		const lifecycle = new WorkspaceRendererLifecycle({
			readState: () => state,
			readCanvas: () => canvas,
			readLayoutSnapshot: () => snapshot,
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize: async () => true,
			bindEvents: () => vi.fn(),
			syncRendererGroups: vi.fn(),
			setRendererDebugState: vi.fn(),
		});
		const footprint = () =>
			vi
				.mocked(applyStableLayout)
				.mock.calls.at(-1)![3]
				.flowNodeFootprints?.get('a');
		await lifecycle.rebuild();
		expect(
			vi.mocked(applyStableLayout).mock.calls.at(-1)![3].bypassFlowCache,
		).toBe(false);
		expect(footprint()?.width).toBeGreaterThan(120);
		expect(footprint()?.height).toBeGreaterThan(44);
		snapshot.positions.set('a', { x: 100, y: 200 });
		measureText.mockClear();
		state.labelMaxWidth = 60;
		await lifecycle.rebuild();
		expect(measureText).not.toHaveBeenCalled();
		expect(footprint()).toBeUndefined();
		await lifecycle.rebuild(false, true);
		expect(measureText).toHaveBeenCalled();
		expect(
			vi.mocked(applyStableLayout).mock.calls.at(-1)![3].bypassFlowCache,
		).toBe(true);
		expect(footprint()?.height).toBe(44);
		expect(footprint()?.width).toBeLessThan(200);
	});

	it('falls back to default Flow dimensions without a canvas measurement context', async () => {
		const state = createState();
		state.mode = 'flow';
		state.labelSize = 80;
		state.grouping.groups = [
			{
				id: 'group',
				name: 'Group 1',
				mode: 'manual',
				color: '#777',
				padding: 0,
			},
		];
		vi.mocked(createWorkspaceGraphRenderer).mockResolvedValue(
			createRenderer(),
		);
		const lifecycle = new WorkspaceRendererLifecycle({
			readState: () => state,
			readCanvas: () => createTestCanvas(),
			readLayoutSnapshot: createLayoutSnapshot,
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize: async () => true,
			bindEvents: () => vi.fn(),
			syncRendererGroups: vi.fn(),
			setRendererDebugState: vi.fn(),
		});
		await lifecycle.rebuild();
		const options = vi.mocked(applyStableLayout).mock.calls.at(-1)![3];
		expect(options).not.toHaveProperty('flowNodeFootprints');
		expect(options.groups).toEqual(state.grouping.groups);
	});

	it('creates a renderer, binds events, and publishes rendered debug state', async () => {
		const state = createState();
		const renderer = createRenderer();
		const unbind = vi.fn();
		const setRendererDebugState = vi.fn();
		const setRenderPending = vi.fn();
		vi.mocked(createWorkspaceGraphRenderer).mockResolvedValue(renderer);

		const lifecycle = new WorkspaceRendererLifecycle({
			readState: () => state,
			readCanvas: () => createTestCanvas(),
			readLayoutSnapshot: () => createLayoutSnapshot(),
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize: async () => true,
			bindEvents: () => unbind,
			syncRendererGroups: vi.fn(),
			setRendererDebugState,
			setRenderPending,
		});

		await lifecycle.rebuild();

		expect(lifecycle.renderer).toBe(renderer);
		expect(createWorkspaceGraphRenderer).toHaveBeenCalledOnce();
		expect(renderer.setSelected).toHaveBeenCalledWith(undefined);
		expect(renderer.setHovered).toHaveBeenCalledWith(undefined);
		expect(renderer.fit).toHaveBeenCalledOnce();
		expect(setRendererDebugState).toHaveBeenLastCalledWith(
			expect.objectContaining({ status: 'rendered' }),
		);
		expect(setRenderPending.mock.calls).toEqual([[true], [false]]);
	});

	it('keeps a reused renderer live across same-kind rebuilds', async () => {
		const renderer = createRenderer();
		let rendererIsStale: (() => boolean) | undefined;
		vi.mocked(createWorkspaceGraphRenderer).mockImplementation(
			async (options) => {
				rendererIsStale = options.isStale;
				return renderer;
			},
		);
		const lifecycle = new WorkspaceRendererLifecycle({
			readState: createState,
			readCanvas: () => createTestCanvas(),
			readLayoutSnapshot: createLayoutSnapshot,
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize: async () => true,
			bindEvents: () => vi.fn(),
			syncRendererGroups: vi.fn(),
			setRendererDebugState: vi.fn(),
		});

		await lifecycle.rebuild();
		expect(rendererIsStale?.()).toBe(false);

		await lifecycle.rebuild();
		expect(createWorkspaceGraphRenderer).toHaveBeenCalledOnce();
		expect(renderer.setGraph).toHaveBeenCalledOnce();
		expect(rendererIsStale?.()).toBe(false);

		await lifecycle.rebuild(false, true, true);
		expect(renderer.setGraph).toHaveBeenLastCalledWith(expect.anything(), {
			preserveViewportScale: true,
			parallelEdgeStyle: 'curve',
		});
		expect(renderer.fit).toHaveBeenCalledOnce();

		lifecycle.dispose();
		expect(rendererIsStale?.()).toBe(true);
	});

	it('applies routing style to the incoming graph and reuses only the current canvas palette', async () => {
		const renderer = createRenderer();
		vi.mocked(createWorkspaceGraphRenderer).mockResolvedValue(renderer);
		let canvas = createTestCanvas();
		let state: WorkspaceState = {
			...createState(),
			activeChartId: 'network',
			mode: 'graph',
			parallelEdgeStyle: 'curve',
		};
		const lifecycle = new WorkspaceRendererLifecycle({
			readState: () => state,
			readCanvas: () => canvas,
			readLayoutSnapshot: createLayoutSnapshot,
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize: async () => true,
			bindEvents: () => vi.fn(),
			syncRendererGroups: vi.fn(),
			setRendererDebugState: vi.fn(),
		});
		await lifecycle.rebuild();
		state = { ...state, activeChartId: 'flow', mode: 'flow' };
		await lifecycle.rebuild(true, true);
		expect(readGraphPalette).toHaveBeenCalledOnce();
		expect(renderer.setGraph).toHaveBeenLastCalledWith(
			expect.anything(),
			expect.objectContaining({ parallelEdgeStyle: 'straight' }),
		);
		lifecycle.refreshPalette();
		const refreshed = vi.mocked(setRendererPalette).mock.calls.at(-1)?.[1];
		expect(refreshed).toBeDefined();
		expect(renderer.clearPinnedHover).toHaveBeenCalledTimes(1);
		state = { ...state, activeChartId: 'network', mode: 'graph' };
		await lifecycle.rebuild(true, true);
		expect(renderer.clearPinnedHover).toHaveBeenCalledTimes(2);
		expect(readGraphPalette).toHaveBeenCalledTimes(2);
		expect(vi.mocked(setRendererPalette).mock.calls.at(-1)?.[1]).toBe(
			refreshed,
		);
		expect(renderer.setGraph).toHaveBeenLastCalledWith(
			expect.anything(),
			expect.objectContaining({ parallelEdgeStyle: 'curve' }),
		);
		// An explicit refresh or a different canvas must pick up the current CSS.
		await lifecycle.rebuild();
		expect(renderer.clearPinnedHover).toHaveBeenCalledTimes(2);
		expect(readGraphPalette).toHaveBeenCalledTimes(3);
		canvas = createTestCanvas();
		state = { ...state, activeChartId: 'other' };
		await lifecycle.rebuild(true, true);
		expect(readGraphPalette).toHaveBeenCalledTimes(4);
		lifecycle.dispose();
	});

	it('keeps Sigma when switching planar modes with a legacy renderer preference', async () => {
		let state: WorkspaceState = {
			...createState(),
			mode: 'graph',
			renderer: 'g6',
		};
		const canvas = createTestCanvas();
		const graphRenderer = createRenderer();
		vi.mocked(getRendererKindForMode).mockReturnValue('sigma');
		vi.mocked(getRendererKind).mockReturnValue('sigma');
		vi.mocked(createWorkspaceGraphRenderer).mockResolvedValue(
			graphRenderer,
		);
		const lifecycle = new WorkspaceRendererLifecycle({
			readState: () => state,
			readCanvas: () => canvas,
			readLayoutSnapshot: createLayoutSnapshot,
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize: async () => true,
			bindEvents: () => vi.fn(),
			syncRendererGroups: vi.fn(),
			setRendererDebugState: vi.fn(),
		});

		await lifecycle.rebuild();
		const firstHost = vi.mocked(createWorkspaceGraphRenderer).mock
			.calls[0]?.[0].container;
		state = { ...state, mode: 'arc' };
		await lifecycle.rebuild();

		expect(graphRenderer.kill).not.toHaveBeenCalled();
		expect(graphRenderer.setGraph).toHaveBeenCalledOnce();
		expect(firstHost?.isConnected).toBe(true);
		expect(createWorkspaceGraphRenderer).toHaveBeenCalledOnce();
		expect(lifecycle.renderer).toBe(graphRenderer);
	});

	it('skips runtime diagnostics until explicitly requested', async () => {
		const renderer = createRenderer();
		const setRendererDebugState = vi.fn();
		vi.mocked(createWorkspaceGraphRenderer).mockResolvedValue(renderer);
		const lifecycle = new WorkspaceRendererLifecycle({
			readState: createState,
			readCanvas: () => createTestCanvas(),
			readLayoutSnapshot: createLayoutSnapshot,
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize: async () => true,
			bindEvents: () => vi.fn(),
			syncRendererGroups: vi.fn(),
			setRendererDebugState,
			shouldCaptureRuntimeDebug: () => false,
		});

		await lifecycle.rebuild();

		expect(setRendererDebugState).not.toHaveBeenCalled();
		expect(serializeRuntimeGraph).not.toHaveBeenCalled();

		lifecycle.publishDebugState();
		expect(serializeRuntimeGraph).toHaveBeenCalledOnce();
		expect(setRendererDebugState).toHaveBeenCalledWith(
			expect.objectContaining({ status: 'rendered' }),
		);
	});

	it('restores ephemeral hover without reading workspace hover state', async () => {
		const state = { ...createState(), hoveredNodeId: 'workspace-hover' };
		let ephemeralHover: string | undefined = 'ephemeral-hover';
		const renderer = createRenderer();
		vi.mocked(createWorkspaceGraphRenderer).mockResolvedValue(renderer);
		const lifecycle = new WorkspaceRendererLifecycle({
			readState: () => state,
			readCanvas: () => createTestCanvas(),
			readLayoutSnapshot: createLayoutSnapshot,
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize: async () => true,
			bindEvents: () => vi.fn(),
			syncRendererGroups: vi.fn(),
			setRendererDebugState: vi.fn(),
			readHoveredNodeId: () => ephemeralHover,
		});
		vi.mocked(createWorkspaceRuntimeGraph).mockReturnValue({
			order: 1,
			size: 0,
			nodes: () => ['a'],
			hasNode: (nodeId: string) => nodeId === 'ephemeral-hover',
		} as never);

		await lifecycle.rebuild();

		expect(renderer.setHovered).toHaveBeenLastCalledWith('ephemeral-hover');

		ephemeralHover = undefined;
		await lifecycle.rebuild();

		expect(renderer.setHovered).toHaveBeenLastCalledWith(undefined);
	});

	it('clears loading state when rendering fails', async () => {
		const state = createState();
		const setRenderPending = vi.fn();
		vi.mocked(applyStableLayout).mockRejectedValueOnce(
			new Error('Layout failed'),
		);
		const lifecycle = new WorkspaceRendererLifecycle({
			readState: () => state,
			readCanvas: () => createTestCanvas(),
			readLayoutSnapshot: () => createLayoutSnapshot(),
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize: async () => true,
			bindEvents: () => vi.fn(),
			syncRendererGroups: vi.fn(),
			setRendererDebugState: vi.fn(),
			setRenderPending,
		});

		await expect(lifecycle.rebuild()).rejects.toThrow('Layout failed');
		expect(setRenderPending.mock.calls).toEqual([[true], [false]]);
	});

	function createNetworkFixture(reducedMotion = false) {
		vi.mocked(getModeCapabilities).mockReturnValue({
			rendererKind: 'sigma',
			usesExternal2DForceSimulation: true,
			supportsFreeNodeDrag: false,
			supportsGroups: false,
			supportsManualGroups: false,
		});
		const state = createState();
		state.mode = 'graph';
		state.enableForceLayout = true;
		const layout = state.charts.find(
			(chart) => chart.id === state.activeChartId,
		)!.layout;
		layout.stableLayout = false;
		layout.networkLayout = 'force-atlas';
		const graph = new Graph();
		graph.addNode('a');
		graph.addNode('b');
		vi.mocked(createWorkspaceRuntimeGraph).mockReturnValue(graph as never);
		const renderer = Object.assign(createRenderer(), {
			runtimeGraph: graph,
		});
		vi.mocked(createWorkspaceGraphRenderer).mockResolvedValue(renderer);

		const canvas = createTestCanvas();
		Object.assign(canvas.ownerDocument, {
			defaultView: { matchMedia: () => ({ matches: reducedMotion }) },
		});
		const lifecycle = new WorkspaceRendererLifecycle({
			readState: () => state,
			readCanvas: () => canvas,
			readLayoutSnapshot: () => createLayoutSnapshot(),
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize: async () => true,
			bindEvents: () => vi.fn(),
			syncRendererGroups: vi.fn(),
			setRendererDebugState: vi.fn(),
		});

		return { state, layout, renderer, graph, lifecycle };
	}

	it('skips Network reheating only when a chart switch restores the snapshot', async () => {
		const { state, lifecycle } = createNetworkFixture();
		const original = state.activeChartId;
		await lifecycle.rebuild(true, true);
		state.activeChartId = 'other';
		await lifecycle.rebuild(true, true);
		state.activeChartId = original;
		vi.mocked(applyStableLayout).mockResolvedValueOnce('restored');
		await lifecycle.rebuild(true, true);
		expect(
			vi.mocked(applyStableLayout).mock.calls.at(-1)![3].chartSwitch,
		).toBe(true);
		expect(D3ForceSimulation).toHaveBeenCalledTimes(2);
		await lifecycle.rebuild(true, true);
		expect(
			vi.mocked(applyStableLayout).mock.calls.at(-1)![3].chartSwitch,
		).toBe(false);
		expect(D3ForceSimulation).toHaveBeenCalledTimes(3);
		lifecycle.dispose();
	});

	it('skips the opening transition when reduced motion is requested', async () => {
		const { lifecycle } = createNetworkFixture(true);
		await lifecycle.rebuild();
		expect(
			vi.mocked(lifecycle.getForceLayoutSimulation()!).start.mock.calls,
		).toEqual([[undefined]]);
		lifecycle.dispose();
	});

	it('starts Network motion after fit and restarts only for a changed topology', async () => {
		const { renderer, graph, lifecycle } = createNetworkFixture();
		await lifecycle.rebuild();
		const simulation = vi.mocked(lifecycle.getForceLayoutSimulation()!);
		expect(simulation.start.mock.calls).toEqual([[undefined, true]]);
		expect(
			vi.mocked(renderer).fit.mock.invocationCallOrder[0],
		).toBeLessThan(simulation.start.mock.invocationCallOrder[0]!);
		await lifecycle.rebuild(true);
		expect(simulation.stop.mock.calls).toHaveLength(1);
		expect(D3ForceSimulation).toHaveBeenCalledTimes(1);

		const expanded = graph.copy();
		expanded.addNode('c');
		vi.mocked(createWorkspaceRuntimeGraph).mockReturnValue(
			expanded as never,
		);
		await lifecycle.rebuild(true);
		expect(
			vi.mocked(lifecycle.getForceLayoutSimulation()!).start.mock.calls,
		).toHaveLength(1);
		expect(D3ForceSimulation).toHaveBeenCalledTimes(2);
		lifecycle.dispose();
	});

	it('restarts Network motion for an edge-only refresh', async () => {
		const { graph, lifecycle } = createNetworkFixture();
		await lifecycle.rebuild();
		const connected = graph.copy();
		connected.addEdge('a', 'b');
		vi.mocked(createWorkspaceRuntimeGraph).mockReturnValue(
			connected as never,
		);
		await lifecycle.rebuild();
		expect(D3ForceSimulation).toHaveBeenCalledTimes(2);
		expect(
			vi.mocked(lifecycle.getForceLayoutSimulation()!).start.mock.calls,
		).toEqual([[new Set(['a', 'b'])]]);
		lifecycle.dispose();
	});

	it.each(['off', 'stable', 'multilevel', 'free'])(
		'preserves the %s layout after fit',
		async (variant) => {
			const { state, layout, lifecycle } = createNetworkFixture();
			if (variant === 'off') state.enableForceLayout = false;
			if (variant === 'stable') layout.stableLayout = true;
			if (variant === 'multilevel')
				layout.networkLayout = 'multilevel-stress';
			if (variant === 'free') state.mode = 'free';
			await lifecycle.rebuild();
			expect(D3ForceSimulation).not.toHaveBeenCalled();
			lifecycle.dispose();
		},
	);

	it('starts group force dragging from displayed positions only when enabled', async () => {
		const state = { ...createState(), enableForceLayout: true };
		const renderer = createRenderer();
		Object.assign(renderer, {
			getNodePosition: vi.fn((id: string) =>
				id === 'a' ? { x: 12, y: 34 } : undefined,
			),
		});
		vi.mocked(createWorkspaceGraphRenderer).mockResolvedValue(renderer);
		const lifecycle = new WorkspaceRendererLifecycle({
			readState: () => state,
			readCanvas: () => createTestCanvas(),
			readLayoutSnapshot: () => createLayoutSnapshot(),
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize: async () => true,
			bindEvents: () => vi.fn(),
			syncRendererGroups: vi.fn(),
			setRendererDebugState: vi.fn(),
		});
		await lifecycle.rebuild();
		const beginGroupDrag = vi.fn();
		vi.spyOn(lifecycle, 'getOrCreateForceLayoutSimulation').mockReturnValue(
			{ beginGroupDrag } as unknown as D3ForceSimulation,
		);
		lifecycle.beginGroupForceDrag(['a', 'missing']);
		expect(beginGroupDrag).toHaveBeenCalledExactlyOnceWith(
			new Map([['a', { x: 12, y: 34 }]]),
		);
		state.enableForceLayout = false;
		lifecycle.beginGroupForceDrag(['a']);
		expect(beginGroupDrag).toHaveBeenCalledOnce();
	});

	it.each([
		'graph',
		'flow',
		'arc',
		'hierarchical-edge-bundling',
		'free',
	] as const)(
		'times the first large %s frame around layout',
		async (mode) => {
			const state = { ...createState(), mode };
			const renderer = createRenderer();
			const yieldToMainThread = vi.fn(async () => undefined);
			vi.mocked(createWorkspaceRuntimeGraph).mockReturnValue({
				order: 200,
				size: 0,
				nodes: () => ['a'],
			} as never);
			vi.mocked(createWorkspaceGraphRenderer).mockResolvedValue(renderer);

			const lifecycle = new WorkspaceRendererLifecycle({
				readState: () => state,
				readCanvas: () => createTestCanvas(),
				readLayoutSnapshot: () => createLayoutSnapshot(),
				readContainerSize: () => ({ width: 800, height: 600 }),
				waitForCanvasSize: async () => true,
				bindEvents: () => vi.fn(),
				syncRendererGroups: vi.fn(),
				setRendererDebugState: vi.fn(),
				isLargeVaultModeActive: () => true,
				yieldToMainThread,
			});

			await lifecycle.rebuild();

			expect(createWorkspaceGraphRenderer).toHaveBeenCalledOnce();
			const layout = vi.mocked(applyStableLayout).mock;
			expect(layout.calls[0]?.[3]).toMatchObject({
				useLayoutWorker: true,
			});
			const renderOrder = vi.mocked(createWorkspaceGraphRenderer).mock
				.invocationCallOrder[0];
			const layoutOrder = layout.invocationCallOrder[0] ?? 0;
			if (mode !== 'free') {
				expect(renderOrder).toBeGreaterThan(layoutOrder);
				expect(renderer.setGraph).not.toHaveBeenCalled();
			} else {
				expect(renderOrder).toBeLessThan(layoutOrder);
				expect(renderer.setGraph).toHaveBeenCalledWith(
					vi.mocked(createWorkspaceRuntimeGraph).mock.results[0]
						?.value,
					{
						preserveViewportScale: false,
						parallelEdgeStyle: 'straight',
					},
				);
			}
			expect(yieldToMainThread).toHaveBeenCalled();
		},
	);

	it('creates a cube renderer for an empty projection', async () => {
		const state = {
			...createState(),
			mode: 'cube' as const,
			projection: {
				nodes: [],
				edges: [],
				rootIds: new Set<string>(),
			},
		};
		const renderer = createRenderer();
		vi.mocked(createWorkspaceRuntimeGraph).mockReturnValue({
			nodes: () => [],
		} as never);
		vi.mocked(createWorkspaceGraphRenderer).mockResolvedValue(renderer);

		const lifecycle = new WorkspaceRendererLifecycle({
			readState: () => state,
			readCanvas: () => createTestCanvas(),
			readLayoutSnapshot: () => createLayoutSnapshot(),
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize: async () => true,
			bindEvents: () => vi.fn(),
			syncRendererGroups: vi.fn(),
			setRendererDebugState: vi.fn(),
		});

		await lifecycle.rebuild();

		expect(createWorkspaceRuntimeGraph).toHaveBeenCalledOnce();
		expect(createWorkspaceGraphRenderer).toHaveBeenCalledOnce();
		expect(lifecycle.renderer).toBe(renderer);
		expect(renderer.fit).toHaveBeenCalledOnce();
	});

	it('unbinds events and kills the renderer on dispose', async () => {
		const state = createState();
		const renderer = createRenderer();
		const unbind = vi.fn();
		vi.mocked(createWorkspaceGraphRenderer).mockResolvedValue(renderer);
		const lifecycle = new WorkspaceRendererLifecycle({
			readState: () => state,
			readCanvas: () => createTestCanvas(),
			readLayoutSnapshot: () => createLayoutSnapshot(),
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize: async () => true,
			bindEvents: () => unbind,
			syncRendererGroups: vi.fn(),
			setRendererDebugState: vi.fn(),
		});

		await lifecycle.rebuild();
		lifecycle.dispose();

		expect(unbind).toHaveBeenCalledOnce();
		expect(renderer.clearHeldBounds).toHaveBeenCalledOnce();
		expect(renderer.kill).toHaveBeenCalledOnce();
		expect(lifecycle.renderer).toBeUndefined();
	});

	it('isolates renderer DOM and tears Cube down before measuring for Sigma', async () => {
		let state: WorkspaceState = { ...createState(), mode: 'cube' };
		const canvas = createTestCanvas();
		const cubeRenderer = createRenderer();
		const sigmaRenderer = createRenderer();
		const events: string[] = [];
		vi.mocked(getRendererKindForMode).mockImplementation((mode) =>
			mode === 'cube' ? 'cube-3d' : 'sigma',
		);
		vi.mocked(getRendererKind).mockImplementation((renderer) =>
			renderer === cubeRenderer ? 'cube-3d' : 'sigma',
		);
		vi.mocked(createWorkspaceGraphRenderer)
			.mockImplementationOnce(async (options) => {
				Object.assign(options.container.style, {
					display: 'grid',
					isolation: 'isolate',
				});
				return cubeRenderer;
			})
			.mockResolvedValueOnce(sigmaRenderer);
		vi.mocked(cubeRenderer.kill).mockImplementation(() =>
			events.push('kill-cube'),
		);
		const waitForCanvasSize = vi.fn(async () => {
			events.push('measure');
			return true;
		});
		const lifecycle = new WorkspaceRendererLifecycle({
			readState: () => state,
			readCanvas: () => canvas,
			readLayoutSnapshot: createLayoutSnapshot,
			readContainerSize: () => ({ width: 800, height: 600 }),
			waitForCanvasSize,
			bindEvents: () => vi.fn(),
			syncRendererGroups: vi.fn(),
			setRendererDebugState: vi.fn(),
		});

		await lifecycle.rebuild();
		const firstHost = vi.mocked(createWorkspaceGraphRenderer).mock
			.calls[0]?.[0].container;
		expect(firstHost).not.toBe(canvas);
		expect(firstHost?.className).toBe('knowledge-workspace-renderer-host');
		expect(firstHost?.style.position).toBe('absolute');
		expect(canvas.style.position).toBe('');

		events.length = 0;
		state = { ...state, mode: 'graph' };
		await lifecycle.rebuild();

		expect(events).toEqual(['kill-cube', 'measure']);
		expect(firstHost?.isConnected).toBe(false);
		const secondHost = vi.mocked(createWorkspaceGraphRenderer).mock
			.calls[1]?.[0].container;
		expect(secondHost).not.toBe(firstHost);
		expect(secondHost).not.toBe(canvas);
		expect(sigmaRenderer.resize).toHaveBeenCalledOnce();
	});
});
