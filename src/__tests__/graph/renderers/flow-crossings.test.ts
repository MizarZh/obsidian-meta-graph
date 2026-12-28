import Graph from 'graphology';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import { describe, expect, it, vi } from 'vitest';
import { CanvasTextWidthCache } from '@/graph/renderers/sigma/canvas-text-metrics';
import type { PlanarEdgeRoute } from '@/layouts/planar-geometry';
import {
	FlowCrossings,
	paintFlowGaps,
} from '@/graph/renderers/sigma/flow-crossings';
import { SigmaParallelEdgeLayer } from '@/graph/renderers/sigma/sigma-parallel-edge-layer';

vi.mock('sigma', () => ({ default: class {} }));

function line(
	id: string,
	source: string,
	target: string,
	x = 0,
	y = 0,
	xx = 80,
	yy = 0,
): PlanarEdgeRoute {
	return {
		id,
		source,
		target,
		start: { x, y },
		commands: [{ kind: 'line', to: { x: xx, y: yy } }],
		parallelRouteOwner: 'layout',
		parallelPath: {
			direction: 'LR',
			kind: 'orthogonal',
			points: [
				{ x, y },
				{ x: xx, y: yy },
			],
		},
	};
}
const across = line('ab', 'a', 'b', 0, 0, 80, 0);
const down = line('cd', 'c', 'd', 40, -20, 40, 20);
const paint = () => ({
	save: vi.fn(),
	restore: vi.fn(),
	beginPath: vi.fn(),
	fill: vi.fn(),
	rect: vi.fn(),
	clearRect: vi.fn(),
	fillStyle: '',
});

describe('flow crossing clearance', () => {
	it.each([false, true])(
		'keeps the main axis continuous and respects the wider shared trunk (vertical %s)',
		(vertical) => {
			const scan = new FlowCrossings(vertical, 120, 100);
			const add = (
				line: PlanarEdgeRoute,
				a: number,
				b: number,
				c: number,
				d: number,
				w: number,
			) => {
				if (vertical) scan.add(line, b, a, d, c, w);
				else scan.add(line, a, b, c, d, w);
			};
			add(down, 60, 92, 60, -30, 2);
			add(across, 0, 28, 120, 28, 2);
			add(line('az', 'a', 'z'), 110, 28, 0, 28, 4);
			const gaps = scan.finish();
			expect(gaps).toEqual([{ u: 60, v: 28, under: 1, over: 2 }]);
			const ctx = paint();
			paintFlowGaps(
				ctx as unknown as CanvasRenderingContext2D,
				gaps,
				vertical,
				'#334455',
			);
			expect(ctx.fillStyle).toBe('#334455');
			expect(ctx.rect.mock.calls).toEqual(
				vertical
					? [
							[24.2, 58.2, 1.8, 3.6],
							[30, 58.2, 1.8, 3.6],
						]
					: [
							[58.2, 24.2, 3.6, 1.8],
							[58.2, 30, 3.6, 1.8],
						],
			);
			expect(ctx.fill).toHaveBeenCalledOnce();
			expect(ctx.restore).toHaveBeenCalledOnce();
		},
	);
	it('avoids turns, joins, crowded runs, invalid samples and clipped or oblique segments', () => {
		const s = new FlowCrossings(false, 100, 100);
		s.add(down, 48, 0, 48, 100, 1);
		s.add(across, 0, 2, 100, 2, 1);
		s.add(across, 0, 10, 100, 10, 1);
		s.add(across, 0, 13, 100, 13, 1);
		s.add(across, 0, 24, 48, 24, 1);
		s.add(across, 0, 32, 100, 32, 1);
		s.add(line('ca', 'c', 'a'), 15, 32, 100, 32, 1);
		s.add(line('bc', 'b', 'c'), 0, 52, 100, 52, 1);
		s.add(line('da', 'd', 'a'), 0, 61, 100, 61, 1);
		s.add(across, 0, 71, 100, 72, 1);
		s.add(across, 0, 81, 100, 81, NaN);
		s.add(across, NaN, 88, 60, 88, 2);
		s.add(across, 0, 92, 30, 92, 2);
		s.add(across, 0, 110, 100, 110, 1);
		expect(s.finish()).toEqual([]);
	});
	it('leaves the drawing intact if the viewport index budget is exceeded', () => {
		const s = new FlowCrossings(false, 4_000_000, 100);
		s.add(across, 0, 28, 4_000_000, 28, 1);
		s.add(down, 44, 0, 44, 60, 1);
		expect(s.finish()).toEqual([]);
	});
});

function scene(fixedCamera = false) {
	const context = paint();
	const state = {
		background: '#fff',
		flowShortcuts: undefined as { ids: Set<string> } | undefined,
	};
	let x = 8,
		zoom = 1;
	const graph = {
		hasEdge: () => true,
		getEdgeAttributes: vi.fn(() => ({
			size: 2,
			lineStyle: 'solid',
			hidden: false,
		})),
	};
	const routes = new Map([
		[across.id, across],
		[down.id, down],
	]);
	const view = {
		setTimeout,
		clearTimeout,
		requestAnimationFrame: vi.fn((f: () => void) => view.setTimeout(f, 16)),
		cancelAnimationFrame: clearTimeout,
	};
	const canvas = { hidden: true, ownerDocument: { defaultView: view } };
	const layer = Object.assign(
		Object.create(SigmaParallelEdgeLayer.prototype),
		{
			getLayoutRoutes: () => routes,
			context,
			canvas,
			syncCanvasSize: () => {},
			hitGrid: new Map(),
			flowRouteIndex: new Map(),
			getState: () => state,
			getGraph: () => graph,
			getEdgeVisualIndex: () => ({
				canvasEdgeIds: [],
				edgeIdsByLogicalId: new Map(),
			}),
			sigma: {
				getDimensions: () => ({ width: 160, height: 110 }),
				getSetting: () => 1,
				getCamera: () => ({
					getState: () => ({
						ratio: fixedCamera ? 1 : 1 / zoom,
						x: 0.5,
						y: 0.5,
						angle: 0,
					}),
				}),
				scaleSize: (value: number) => value,
				getGraphToViewportRatio: () => zoom,
				graphToViewport: () => ({ x, y: 50 }),
			},
		},
	) as SigmaParallelEdgeLayer;
	return {
		layer,
		canvas,
		routes,
		context,
		graph,
		state,
		refit: (next: number) => {
			x = next;
		},
		zoom: (next: number) => {
			zoom = next;
		},
	};
}
function openingLayer() {
	const frames = new Map<number, () => void>();
	let id = 0;
	const view = {
		requestAnimationFrame: (cb: () => void) => {
			frames.set(++id, cb);
			return id;
		},
		cancelAnimationFrame: (frame: number) => frames.delete(frame),
	};
	const context = { ...paint(), setTransform: vi.fn() };
	const canvas = {
		style: {},
		ownerDocument: { defaultView: view },
		getContext: () => context,
	};
	const container = {
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	};
	const sigma = {
		createCanvasContext: vi.fn(),
		getCanvases: () => ({ 'parallel-edges': canvas }),
		getContainer: () => container,
		getDimensions: () => ({ width: 120, height: 80 }),
		on: vi.fn(),
		off: vi.fn(),
		killLayer: vi.fn(),
	};
	const graph: RuntimeGraph = new Graph();
	const layer = new SigmaParallelEdgeLayer(
		sigma as unknown as ConstructorParameters<
			typeof SigmaParallelEdgeLayer
		>[0],
		() => graph,
		() => ({ selectedEdgeColor: 'blue', mutedEdgeColor: 'gray' }),
		() => 1,
		new CanvasTextWidthCache(),
		undefined,
		undefined,
		() =>
			new Map([
				[across.id, across],
				[down.id, down],
			]),
	);
	return { layer, view, context, frames };
}

describe('Sigma flow crossing layer', () => {
	it('lets the initial Sigma fit paint once and cancel the fallback in the same frame', async () => {
		const { layer, view, context, frames } = openingLayer();
		expect(frames.size).toBe(0);
		view.requestAnimationFrame(() => layer.update());
		await Promise.resolve();
		expect(frames.size).toBe(2);
		for (const callback of frames.values()) callback();
		expect(context.clearRect).toHaveBeenCalledTimes(1);
		layer.kill();
	});
	it('paints without an initial render and never reschedules a disposed layer', async () => {
		const current = openingLayer();
		const disposed = openingLayer();
		disposed.layer.kill();
		await Promise.resolve();
		expect(disposed.frames.size).toBe(0);
		expect(current.frames.size).toBe(1);
		for (const callback of current.frames.values()) callback();
		expect(current.context.clearRect).toHaveBeenCalledTimes(1);
		current.layer.kill();
	});

	it('tracks native routes on a refit with an unchanged camera and excludes simplified links', () => {
		const { layer, canvas, context, state, graph, refit } = scene();
		layer.update();
		expect(canvas.hidden).toBe(false);
		expect(context.rect.mock.calls[0]?.[0]).toBeCloseTo(46.2);
		state.background = '#111';
		layer.update();
		expect(context.fillStyle).toBe('#111');
		expect(graph.getEdgeAttributes).toHaveBeenCalledTimes(2);
		refit(18);
		layer.update();
		expect(context.rect.mock.calls.at(-1)?.[0]).toBeCloseTo(56.2);
		state.flowShortcuts = { ids: new Set([down.id]) };
		layer.update();
		expect(canvas.hidden).toBe(true);
		state.flowShortcuts = undefined;
		layer.update();
		expect(canvas.hidden).toBe(false);
	});
	it('reprojects crossings when only the graph-to-viewport scale changes', () => {
		const { layer, context, zoom } = scene(true);
		layer.update();
		expect(context.rect.mock.calls.at(-1)?.[0]).toBeCloseTo(46.2);
		zoom(1.5);
		layer.update();
		expect(context.rect.mock.calls.at(-1)?.[0]).toBeCloseTo(66.2);
	});
	it('batches camera changes, then draws at the final projection', () => {
		vi.useFakeTimers();
		try {
			const { layer, canvas, graph, zoom, context } = scene();
			layer.update();
			for (const z of [1.1, 1.2, 1.3, 1.5]) {
				zoom(z);
				layer.update();
				vi.advanceTimersByTime(17);
				expect(canvas.hidden).toBe(true);
			}
			expect(graph.getEdgeAttributes).toHaveBeenCalledTimes(2);
			vi.advanceTimersByTime(100);
			expect(graph.getEdgeAttributes).toHaveBeenCalledTimes(4);
			expect(context.rect.mock.calls.at(-1)?.[0]).toBeCloseTo(66.2);
			expect(canvas.hidden).toBe(false);
			zoom(1);
			layer.update();
			layer.refreshRoutingIndex();
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});
	it('skips free curves, non-flow paths and transparent backgrounds', () => {
		const { layer, routes, state, canvas, graph } = scene();
		const first = { ...across };
		routes.set(across.id, first);
		first.parallelPath = { ...across.parallelPath!, kind: 'curve' };
		layer.update();
		first.parallelPath = undefined;
		layer.update();
		first.parallelPath = across.parallelPath;
		state.background = 'transparent';
		layer.update();
		expect(canvas.hidden).toBe(true);
		expect(graph.getEdgeAttributes).not.toHaveBeenCalled();
	});
});
