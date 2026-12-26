import { describe, expect, it, vi } from 'vitest';
import Graphology from 'graphology';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import { calculateLabelOpacity } from '@/graph/renderers/sigma/label-opacity';
import type { SigmaRenderer as SigmaRendererType } from '@/graph/renderers/sigma/sigma-renderer';

describe('label opacity', () => {
	it('keeps the configured opacity before the fade distance', () => {
		expect(calculateLabelOpacity(1.5, 1)).toBe(1);
		expect(calculateLabelOpacity(1.5, 1.5)).toBe(1);
	});

	it('fades completely over a short distance', () => {
		expect(calculateLabelOpacity(1.5, 1.675)).toBeCloseTo(0.5);
		expect(calculateLabelOpacity(1.5, 1.85)).toBe(0);
		expect(calculateLabelOpacity(1.5, 3)).toBe(0);
	});
});

describe('SigmaRenderer refresh', () => {
	it('does not freeze a stale unit box before Sigma processes the Network layout', async () => {
		const context = Object.assign(class {}, {
			BOOL: 35670,
			BYTE: 5120,
			UNSIGNED_BYTE: 5121,
			SHORT: 5122,
			UNSIGNED_SHORT: 5123,
			INT: 5124,
			UNSIGNED_INT: 5125,
			FLOAT: 5126,
			TRIANGLES: 4,
		});
		vi.stubGlobal('WebGLRenderingContext', context);
		vi.stubGlobal('WebGL2RenderingContext', context);
		const { SigmaRenderer } =
			await import('@/graph/renderers/sigma/sigma-renderer');
		const renderer = Object.create(
			SigmaRenderer.prototype,
		) as SigmaRendererType;
		const graph = new Graphology();
		graph.addNode('left', { x: -15, y: 9 });
		graph.addNode('right', { x: 18, y: -12 });
		const setCustomBBox = vi.fn();
		const scheduleRefresh = vi.fn();
		Object.assign(renderer, {
			graph,
			instance: {
				getBBox: () => ({ x: [0, 1], y: [0, 1] }),
				getCustomBBox: () => null,
				setCustomBBox,
				scheduleRefresh,
			},
		});
		renderer.beginForceMotion();
		expect(setCustomBBox).not.toHaveBeenCalled();
		expect(scheduleRefresh).toHaveBeenCalledOnce();
		graph.setNodeAttribute('right', 'x', 20);
		renderer.holdForceDragBounds();
		expect(setCustomBBox).toHaveBeenCalledWith({
			x: [-15, 20],
			y: [-12, 9],
		});
	});
	it('reprocesses released drag bounds without resetting the camera or releasing Flow spacing bounds', async () => {
		const context = Object.assign(class {}, {
			BOOL: 35670,
			BYTE: 5120,
			UNSIGNED_BYTE: 5121,
			SHORT: 5122,
			UNSIGNED_SHORT: 5123,
			INT: 5124,
			UNSIGNED_INT: 5125,
			FLOAT: 5126,
			TRIANGLES: 4,
		});
		vi.stubGlobal('WebGLRenderingContext', context);
		vi.stubGlobal('WebGL2RenderingContext', context);
		const { SigmaRenderer } =
			await import('@/graph/renderers/sigma/sigma-renderer');
		const renderer = Object.create(
			SigmaRenderer.prototype,
		) as SigmaRendererType;
		let bounds: { x: number[]; y: number[] } | null = {
			x: [0, 100],
			y: [0, 100],
		};
		const calls: string[] = [];
		const scheduleRefresh = vi.fn(() => calls.push('reprocess'));
		const getCamera = vi.fn();
		Object.assign(renderer, {
			instance: {
				getCustomBBox: () => bounds,
				setCustomBBox: (next: typeof bounds) => {
					bounds = next;
					calls.push('release');
				},
				scheduleRefresh,
				getCamera,
			},
		});
		renderer.clearHeldBounds();
		expect(calls).toEqual(['release', 'reprocess']);
		expect(scheduleRefresh).toHaveBeenCalledWith();
		expect(getCamera).not.toHaveBeenCalled();
		renderer.clearHeldBounds();
		expect(scheduleRefresh).toHaveBeenCalledTimes(1);
		bounds = { x: [0, 100], y: [0, 100] };
		Object.assign(renderer, { spacingBoundsHeld: true });
		renderer.clearHeldBounds();
		expect(bounds).not.toBeNull();
		expect(scheduleRefresh).toHaveBeenCalledTimes(1);
	});
	it('updates Flow dimensions before bounds and reprocesses changed normalization', async () => {
		const context = Object.assign(class {}, {
			BOOL: 35670,
			BYTE: 5120,
			UNSIGNED_BYTE: 5121,
			SHORT: 5122,
			UNSIGNED_SHORT: 5123,
			INT: 5124,
			UNSIGNED_INT: 5125,
			FLOAT: 5126,
			TRIANGLES: 4,
		});
		vi.stubGlobal('WebGLRenderingContext', context);
		vi.stubGlobal('WebGL2RenderingContext', context);
		const { SigmaRenderer } =
			await import('@/graph/renderers/sigma/sigma-renderer');
		const renderer = Object.create(
			SigmaRenderer.prototype,
		) as SigmaRendererType;
		const graph = new Graphology();
		graph.addNode('a', { x: 100, y: 200 });
		graph.addNode('b', { x: 300, y: 400 });
		const calls: string[] = [];
		let bounds: { x: number[]; y: number[] } | null = null;
		const scheduleRefresh = vi.fn(() => {
			calls.push('refresh');
		});
		Object.assign(renderer, {
			graph,
			hasFlowTitles: true,
			flowTitleGroups: [],
			instance: {
				resize: () => {
					calls.push('resize');
				},
				getDimensions: () => {
					calls.push('dimensions');
					return { width: 800, height: 600 };
				},
				getCustomBBox: () => bounds,
				setCustomBBox: (value: typeof bounds) => {
					bounds = value;
					calls.push('bounds');
				},
				scheduleRefresh,
				getCamera: () => ({
					isAnimated: () => false,
					hasState: () => false,
					animatedReset: () => {
						calls.push('fit');
					},
				}),
			},
		});
		renderer.fit();
		expect(calls).toEqual([
			'resize',
			'dimensions',
			'bounds',
			'refresh',
			'fit',
		]);
		expect(bounds).not.toBeNull();
		calls.length = 0;
		renderer.resize();
		expect(calls).toEqual(['resize', 'dimensions', 'refresh']);
		graph.setNodeAttribute('b', 'x', 900);
		calls.length = 0;
		renderer.fit();
		expect(calls).toEqual([
			'resize',
			'dimensions',
			'bounds',
			'refresh',
			'fit',
		]);
		// Text mode uses the same pixel reservations as ELK, even for wide graphs.
		graph.setNodeAttribute('a', 'flowTextBox', { width: 300, height: 32 });
		renderer.fit({ layoutReference: true });
		expect(bounds).toEqual({ x: [230, 770], y: [30, 570] });
		const reference = bounds;
		renderer.fit({ layoutReference: true });
		expect(bounds).toEqual(reference);
		renderer.fit();
		expect(bounds).toEqual({ x: [100, 900], y: [200, 400] });
		Object.assign(renderer, { hasFlowTitles: false });
		renderer.fit({ layoutReference: true });
		expect(bounds).toEqual(reference);
		renderer.clearHeldBounds();
		expect(bounds).toEqual(reference);
		renderer.fit();
		expect(bounds).toBeNull();
	});

	it('refreshes only changed selections and schedules rendering before focus', async () => {
		const WebGLContext = Object.assign(class {}, {
			BOOL: 0x8b56,
			BYTE: 0x1400,
			UNSIGNED_BYTE: 0x1401,
			SHORT: 0x1402,
			UNSIGNED_SHORT: 0x1403,
			INT: 0x1404,
			UNSIGNED_INT: 0x1405,
			FLOAT: 0x1406,
			TRIANGLES: 0x0004,
		});
		vi.stubGlobal('WebGLRenderingContext', WebGLContext);
		vi.stubGlobal('WebGL2RenderingContext', WebGLContext);
		const { SigmaRenderer } =
			await import('@/graph/renderers/sigma/sigma-renderer');
		const renderer = Object.create(
			SigmaRenderer.prototype,
		) as SigmaRendererType;
		const graph: RuntimeGraph = new Graphology();
		for (let i = 0; i < 1000; i++) graph.addNode(`node-${i}`);
		const refresh = vi.fn();
		const animate = vi.fn();
		Object.assign(renderer, {
			graph,
			instance: {
				refresh,
				getNodeDisplayData: () => ({ x: 0.2, y: 0.7 }),
				getCamera: () => ({
					animate,
					getState: () => ({ ratio: 0.25 }),
				}),
			},
		});
		renderer.setSelected('node-0');
		expect(refresh).toHaveBeenLastCalledWith({
			partialGraph: { nodes: ['node-0'], edges: [] },
			skipIndexation: false,
			schedule: true,
		});
		renderer.setSelected('node-999');
		expect(refresh).toHaveBeenLastCalledWith({
			partialGraph: { nodes: ['node-0', 'node-999'], edges: [] },
			skipIndexation: false,
			schedule: true,
		});
		renderer.focusNode('node-999');
		expect(animate).toHaveBeenCalledWith(
			{ x: 0.2, y: 0.7, ratio: 0.25 },
			{ duration: 350 },
		);
		renderer.setSelected('node-999');
		expect(refresh).toHaveBeenCalledTimes(2);
		graph.dropNode('node-999');
		renderer.setSelected(undefined);
		expect(refresh).toHaveBeenCalledTimes(2);
		renderer.setSelected('node-0');
		renderer.setSelected(undefined);
		expect(refresh).toHaveBeenLastCalledWith({
			partialGraph: { nodes: ['node-0'], edges: [] },
			skipIndexation: false,
			schedule: true,
		});
	});

	it('holds spacing bounds through repeated rebuilds and releases them on fit', async () => {
		const WebGLContext = Object.assign(class {}, {
			BOOL: 0x8b56,
			BYTE: 0x1400,
			UNSIGNED_BYTE: 0x1401,
			SHORT: 0x1402,
			UNSIGNED_SHORT: 0x1403,
			INT: 0x1404,
			UNSIGNED_INT: 0x1405,
			FLOAT: 0x1406,
			TRIANGLES: 0x0004,
		});
		vi.stubGlobal('WebGLRenderingContext', WebGLContext);
		vi.stubGlobal('WebGL2RenderingContext', WebGLContext);
		const { SigmaRenderer } =
			await import('@/graph/renderers/sigma/sigma-renderer');
		const renderer = Object.create(
			SigmaRenderer.prototype,
		) as SigmaRendererType;
		const originalBounds = { x: [0, 100], y: [0, 100] };
		let bounds: typeof originalBounds | null = null;
		const animatedReset = vi.fn();
		const hasState = vi.fn(() => false);
		const isAnimated = vi.fn(() => false);
		const getBBox = vi.fn(() => originalBounds);
		Object.assign(renderer, {
			graph: new Graphology(),
			dropSize: vi.fn(),
			clearSizes: vi.fn(),
			instance: {
				resize: vi.fn(),
				getBBox,
				scheduleRefresh: vi.fn(),
				getCustomBBox: () => bounds,
				setCustomBBox: (value: typeof bounds) => {
					bounds = value;
				},
				setGraph: vi.fn(),
				getCamera: () => ({ animatedReset, hasState, isAnimated }),
			},
			updateHoveredNeighborhood: vi.fn(),
			syncGroupFocus: vi.fn(),
			hoverRefreshCoordinator: { synchronize: vi.fn() },
			parallelEdgeLayer: { invalidate: vi.fn() },
			groupOverlayLayer: { update: vi.fn() },
		});
		for (const span of [200, 400]) {
			const graph: RuntimeGraph = new Graphology();
			renderer.clearHeldBounds();
			renderer.setGraph(graph, { preserveViewportScale: true });
			expect(bounds).toEqual(originalBounds);
			getBBox.mockReturnValue({ x: [0, span], y: [0, span] });
		}
		expect(getBBox).toHaveBeenCalledOnce();
		renderer.fit();
		expect(bounds).toBeNull();
		expect(animatedReset).toHaveBeenCalledOnce();
		hasState.mockReturnValue(true);
		renderer.fit();
		expect(animatedReset).toHaveBeenCalledOnce();
		isAnimated.mockReturnValue(true);
		renderer.fit();
		expect(animatedReset).toHaveBeenCalledTimes(2);
	});

	it('coalesces node paint events through Sigma without another full refresh', async () => {
		const context = Object.assign(class {}, {
			BOOL: 35670,
			BYTE: 5120,
			UNSIGNED_BYTE: 5121,
			SHORT: 5122,
			UNSIGNED_SHORT: 5123,
			INT: 5124,
			UNSIGNED_INT: 5125,
			FLOAT: 5126,
			TRIANGLES: 4,
		});
		vi.stubGlobal('WebGLRenderingContext', context);
		vi.stubGlobal('WebGL2RenderingContext', context);
		const frame = vi.fn<FrameRequestCallback>();
		const requestFrame = vi.fn((callback: FrameRequestCallback) => {
			frame.mockImplementation(callback);
			return 1;
		});
		vi.stubGlobal('requestAnimationFrame', requestFrame);
		try {
			const { default: Sigma } = await import('sigma');
			const { SigmaRenderer } =
				await import('@/graph/renderers/sigma/sigma-renderer');
			const graph = new Graphology();
			graph.addNode('a');
			graph.addNode('b');
			graph.addNode('untouched');
			graph.addEdge('a', 'b');
			const render = vi.fn();
			const updateNode = vi.fn();
			// Exercise Sigma's actual graph listeners, refresh and frame scheduler
			// without constructing a WebGL context.
			const instance = Object.assign(Object.create(Sigma.prototype), {
				graph,
				activeListeners: {},
				render,
				updateNode,
			}) as { bindGraphHandlers(): void };
			instance.bindGraphHandlers();
			const refresh = vi.fn();
			const refreshRoutingIndex = vi.fn();
			const renderer = Object.assign(
				Object.create(SigmaRenderer.prototype),
				{
					graph,
					instance,
					refresh,
					parallelEdgeLayer: { refreshRoutingIndex },
				},
			) as SigmaRendererType;
			graph.mergeNodeAttributes('a', { color: '#aaaaaa' });
			graph.mergeNodeAttributes('b', { opacity: 0.5 });
			renderer.refreshGraphStyles(['a', 'b']);
			expect(updateNode.mock.calls).toEqual([['a'], ['b']]);
			expect(requestFrame).toHaveBeenCalledOnce();
			expect(refreshRoutingIndex).not.toHaveBeenCalled();
			expect(refresh).not.toHaveBeenCalled();
			frame(0);
			expect(render).toHaveBeenCalledOnce();

			renderer.refreshGraphStyles();
			expect(refreshRoutingIndex).toHaveBeenCalledOnce();
			expect(refresh).toHaveBeenCalledOnce();
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('lets the Sigma afterRender event own the parallel Canvas update', async () => {
		const WebGLContext = Object.assign(class {}, {
			BOOL: 0x8b56,
			BYTE: 0x1400,
			UNSIGNED_BYTE: 0x1401,
			SHORT: 0x1402,
			UNSIGNED_SHORT: 0x1403,
			INT: 0x1404,
			UNSIGNED_INT: 0x1405,
			FLOAT: 0x1406,
			TRIANGLES: 0x0004,
		});
		vi.stubGlobal('WebGLRenderingContext', WebGLContext);
		vi.stubGlobal('WebGL2RenderingContext', WebGLContext);
		const sigmaRendererModule: typeof import('@/graph/renderers/sigma/sigma-renderer') =
			await import('@/graph/renderers/sigma/sigma-renderer');
		const SigmaRenderer = sigmaRendererModule.SigmaRenderer;
		const refresh = vi.fn();
		const update = vi.fn();
		const renderer = Object.create(
			SigmaRenderer.prototype,
		) as SigmaRendererType;
		Object.assign(renderer, {
			graph: { getAttribute: () => undefined },
			instance: { refresh },
			parallelEdgeLayer: { update },
			hoverRefreshCoordinator: { synchronize: vi.fn() },
			groupOverlayLayer: { setFocusedNode: vi.fn() },
			layoutGroupLayer: { setFocusedNode: vi.fn() },
		});

		renderer.refresh();

		expect(refresh).toHaveBeenCalledOnce();
		expect(update).not.toHaveBeenCalled();
	});
});
