import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSigmaHoverRefreshIndex } from '@/graph/renderers/sigma/sigma-hover-refresh';
import {
	reduceSigmaEdge,
	type FlowShortcutState,
} from '@/graph/renderers/sigma/sigma-hover-policy';
import type { GraphPalette } from '@/graph/styles/graph-styles';
import Graphology from 'graphology';
import type {
	RuntimeGraph,
	RuntimeEdgeAttributes,
} from '@/graph/model/graphology-adapter';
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
	beforeEach(() => {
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
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('resolves both label colors again when switching theme or palette', async () => {
		const { SigmaRenderer } =
			await import('@/graph/renderers/sigma/sigma-renderer');
		const setSetting = vi.fn();
		const renderer = Object.assign(Object.create(SigmaRenderer.prototype), {
			palette: { background: '#ffffff' },
			instance: { setSetting },
			refresh: vi.fn(),
		}) as Pick<SigmaRendererType, 'setLabelTheme' | 'setPalette'> & {
			getLabelColor(): string;
			getLabelBackground(): string;
		};
		const theme = {
			labelLightTextColor: '#212121',
			labelLightBackgroundColor: '#fafafa',
			labelLightBackgroundOpacity: 0,
			labelDarkTextColor: '#eeeeee',
			labelDarkBackgroundColor: '#161616',
			labelDarkBackgroundOpacity: 0.5,
		};
		renderer.setLabelTheme(theme);
		expect(renderer.getLabelColor()).toBe('#212121');
		expect(renderer.getLabelBackground()).toBe('transparent');
		renderer.setPalette({ background: '#151515' } as GraphPalette);
		expect(renderer.getLabelColor()).toBe('#eeeeee');
		expect(renderer.getLabelBackground()).toContain('0.5');
		renderer.setLabelTheme({ ...theme, labelDarkTextColor: '#ffff00' });
		expect(renderer.getLabelColor()).toBe('#ffff00');
		expect(setSetting).toHaveBeenLastCalledWith('labelColor', {
			color: '#ffff00',
		});
	});

	it('does not freeze a stale unit box before Sigma processes the Network layout', async () => {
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
	it('reuses native normalization when a route stays within the node extent', async () => {
		const { SigmaRenderer } =
			await import('@/graph/renderers/sigma/sigma-renderer');
		const renderer = Object.create(
			SigmaRenderer.prototype,
		) as SigmaRendererType;
		const setCustomBBox = vi.fn();
		const scheduleRefresh = vi.fn();
		const extent = { x: [-10, 10], y: [0, 20] };
		Object.assign(renderer, {
			scene: { extent },
			instance: {
				getCustomBBox: () => null,
				getBBox: () => ({ x: [-10, 10], y: [0, 20] }),
				setCustomBBox,
				scheduleRefresh,
			},
		});
		renderer.clearHeldBounds();
		expect(setCustomBBox).not.toHaveBeenCalled();
		expect(scheduleRefresh).not.toHaveBeenCalled();
		extent.y = [-50, 20];
		renderer.clearHeldBounds();
		expect(setCustomBBox).toHaveBeenCalledWith(extent);
		expect(scheduleRefresh).toHaveBeenCalledOnce();
	});

	it('updates Flow dimensions before bounds and reprocesses changed normalization', async () => {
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

	it('filters logical shortcuts across bends without modifying graph visibility', async () => {
		const { SigmaRenderer } =
			await import('@/graph/renderers/sigma/sigma-renderer');
		const graph: RuntimeGraph = new Graphology();
		for (const node of ['a', 'bend', 'b']) graph.addNode(node);
		const attrs: RuntimeEdgeAttributes = {
			relation: 'leads-to',
			type: 'arrow',
			hidden: false,
			forceLabel: true,
			lineStyle: 'solid',
			logicalSource: 'a',
			logicalTarget: 'b',
			logicalEdgeId: 'ab',
			label: 'link',
			size: 1,
			color: '#123456',
		};
		graph.addEdgeWithKey('first', 'a', 'bend', attrs);
		graph.addEdgeWithKey('last', 'bend', 'b', attrs);
		const refresh = vi.fn();
		const renderer = Object.assign(Object.create(SigmaRenderer.prototype), {
			graph,
			hoverRefreshIndex: createSigmaHoverRefreshIndex(graph),
			hoverRefreshCoordinator: { flush: vi.fn(), synchronize: vi.fn() },
			instance: { refresh },
		}) as SigmaRendererType;
		renderer.setFlowShortcutEdges(new Set(['ab']));
		expect(refresh).toHaveBeenCalledWith({
			partialGraph: { edges: ['first', 'last'] },
			skipIndexation: false,
			schedule: true,
		});
		renderer.setFlowShortcutEdges(new Set(['ab']));
		expect(refresh).toHaveBeenCalledOnce();
		renderer.setSelected('a');
		expect(refresh).toHaveBeenLastCalledWith(
			expect.objectContaining({
				partialGraph: { nodes: ['a'], edges: ['first', 'last'] },
			}),
		);
		renderer.setFlowShortcutEdges(new Set());
		expect(refresh).toHaveBeenCalledTimes(3);
		for (const id of graph.edges()) {
			const data = graph.getEdgeAttributes(id);
			const ids = new Set(['ab']);
			const render = (focus: Omit<FlowShortcutState, 'ids'>) =>
				reduceSigmaEdge(
					data,
					{ flowShortcuts: { ids, ...focus } },
					{} as GraphPalette,
					graph.extremities(id),
					id,
				);
			expect(render({})).toMatchObject({ hidden: true, label: null });
			for (const focus of [
				{ hoveredNodeId: 'b' },
				{ pinnedNodeId: 'a' },
				{ selectedNodeId: 'b' },
				{ selectedEdgeId: 'ab' },
			] as const) {
				expect(render(focus).hidden).toBeFalsy();
			}
			expect(data.hidden).toBe(false);
		}
	});

	it('refreshes only changed selections and schedules rendering before focus', async () => {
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

	it('enables native edge labels only when the first label is added and disables them after removal', async () => {
		const { SigmaRenderer } =
			await import('@/graph/renderers/sigma/sigma-renderer');
		const graph = new Graphology();
		graph.addNode('a');
		graph.addNode('b');
		graph.addEdgeWithKey('e', 'a', 'b', { label: '' });
		const setSetting = vi.fn();
		const renderer = Object.assign(Object.create(SigmaRenderer.prototype), {
			graph,
			instance: { setSetting },
			refresh: vi.fn(),
			updateHoveredNeighborhood: vi.fn(),
			parallelEdgeLayer: { refreshRoutingIndex: vi.fn() },
		}) as SigmaRendererType;
		renderer.refreshGraphStyles();
		graph.setEdgeAttribute('e', 'label', 'Next');
		renderer.refreshGraphStyles();
		renderer.refreshGraphStyles();
		graph.setEdgeAttribute('e', 'label', '');
		renderer.refreshGraphStyles();
		expect(setSetting.mock.calls).toEqual([
			['renderEdgeLabels', true],
			['renderEdgeLabels', false],
		]);
	});

	it('lets the Sigma afterRender event own the parallel Canvas update', async () => {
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
