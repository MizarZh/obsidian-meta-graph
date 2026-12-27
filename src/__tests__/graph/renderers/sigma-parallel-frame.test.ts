import { expect, it, vi } from 'vitest';
import Graph from 'graphology';
import { SigmaParallelEdgeLayer } from '@/graph/renderers/sigma/sigma-parallel-edge-layer';
import type { EdgeVisualMetrics } from '@/graph/renderers/sigma/sigma-edge-visual-metrics';

vi.mock('sigma', () => ({ default: class {} }));

it('picks only the latest projected path after several frames without pointer events', () => {
	const graph = new Graph();
	graph.addNode('a', { x: 5, y: 10, size: 1 });
	graph.addNode('b', { x: 195, y: 100, size: 1 });
	const bends = [
		{ x: 5, y: 10 },
		{ x: 80, y: 10 },
		{ x: 80, y: 100 },
		{ x: 195, y: 100 },
	];
	graph.addDirectedEdgeWithKey('line', 'a', 'b', {
		parallelCount: 2,
		parallelLane: 0,
		size: 1,
		lineStyle: 'solid',
		flowRoute: bends,
		flowRouteKind: 'orthogonal',
		flowRouteDirection: 'LR',
	});
	let pan = 0;
	const routes: unknown[] = [];
	const layer = Object.assign(
		Object.create(SigmaParallelEdgeLayer.prototype),
		{
			sigma: {
				getDimensions: () => ({ width: 300, height: 200 }),
				getSetting: () => 1,
				getCamera: () => ({ getState: () => ({ ratio: 1 }) }),
				graphToViewport: ({ x, y }: { x: number; y: number }) => ({
					x: x + pan,
					y,
				}),
				scaleSize: (size: number) => size,
			},
			context: { clearRect() {} },
			canvas: {},
			getGraph: () => graph,
			getState: () => ({}),
			onTopologyChange: vi.fn(),
			cancelScheduledUpdate() {},
			syncCanvasSize() {},
			routeCache: new Map(),
			hitGrid: new Map(),
			drawActualRoute: ({ route }: { route: unknown }) =>
				routes.push(route),
		},
	) as SigmaParallelEdgeLayer;
	const pick = (x: number) => layer.getEdgeAtViewportPosition({ x, y: 60 });
	layer.update();
	expect(pick(80)).toBe('line');
	layer.update();
	expect(routes[1]).toBe(routes[0]);
	pan = 20;
	layer.update();
	pan = 40;
	layer.update();
	expect(pick(80)).toBeUndefined();
	expect(pick(100)).toBeUndefined();
	expect(pick(120)).toBe('line');
	// Only the interior bends change, with both node positions unchanged.
	bends[1]!.x = bends[2]!.x = 104;
	layer.update();
	expect(pick(120)).toBeUndefined();
	expect(pick(144)).toBe('line');
	graph.setEdgeAttribute('line', 'hidden', true);
	layer.update();
	expect(pick(144)).toBeUndefined();
});

it('indexes only requested cells, including exact hit radii at tile boundaries and ties', () => {
	const hitGrid = new Map<string, unknown>();
	const line = (edgeId: string, x: number) => ({
		visual: { edgeId },
		metrics: { hitWidth: 8 },
		route: {
			points: [
				{ x, y: 10 },
				{ x, y: 180 },
			],
			bounds: { left: x, right: x, top: 10, bottom: 180 },
		},
	});
	const layer = Object.assign(
		Object.create(SigmaParallelEdgeLayer.prototype),
		{
			hitGrid,
			sigma: { getDimensions: () => ({ width: 256, height: 192 }) },
			indexedRoutes: [
				line('first', 60),
				line('second', 68),
				line('last', 132),
			],
		},
	) as SigmaParallelEdgeLayer;
	const pick = (x: number, y = 64) =>
		layer.getEdgeAtViewportPosition({ x, y });
	expect(pick(64)).toBe('first');
	expect([...hitGrid.keys()]).toEqual(['1:1']);
	expect(pick(64.001)).toBe('second');
	expect(pick(127.999)).toBeUndefined();
	expect(hitGrid.size).toBe(1);
	expect(pick(128)).toBe('last');
	expect(pick(132, 184)).toBe('last');
	expect(pick(132, 184.001)).toBeUndefined();
	expect(pick(60, 6)).toBe('first');
	expect(hitGrid.size).toBe(4);
});

it('shares frame metrics while preserving focus shields, picking order and zoom', () => {
	let zoom = 1;
	const ids = ['selected', 'hovered', 'plain', 'other'];
	const state = {
		flowShortcuts: {
			ids: new Set<string>(),
			selectedEdgeId: 'selected',
			hoveredNodeId: '',
		},
		selectedEdgeId: 'selected',
		hoveredEdgeId: 'hovered',
	};
	const graph = {
		getEdgeAttribute: () => false,
		hasEdge: () => true,
		getEdgeAttributes: () => ({ size: 4, parallelCount: 4 }),
		source: () => 'a',
		target: () => 'b',
		isDirected: () => true,
	};
	const calls: string[] = [];
	const picks: string[] = [];
	const metrics: EdgeVisualMetrics[] = [];
	type Item = { visual: { edgeId: string }; metrics: EdgeVisualMetrics };
	const layer = Object.assign(
		Object.create(SigmaParallelEdgeLayer.prototype),
		{
			cancelScheduledUpdate() {},
			syncCanvasSize() {},
			context: { clearRect() {} },
			canvas: {},
			getState: () => state,
			getGraph: () => graph,
			getEdgeVisualIndex: () => ({
				canvasEdgeIds: ids,
				edgeIdsByLogicalId: new Map(),
			}),
			readLabelStyle: () => ({ background: 'white' }),
			getPixelRatio: () => 1,
			sigma: {
				getDimensions: () => ({ width: 100, height: 100 }),
				getSetting: () => 0,
				getCamera: () => ({ getState: () => ({ ratio: 1 / zoom }) }),
				scaleSize: (size: number) => size * zoom,
			},
			getRoute: () => ({
				route: { bounds: { left: 0, top: 0, right: 90, bottom: 90 } },
			}),
			hitGrid: new Map(),
			indexRoute: (item: Item) => picks.push(item.visual.edgeId),
			drawFocusShield: (item: Item) =>
				calls.push('shield ' + item.visual.edgeId),
			drawActualRoute(item: Item) {
				calls.push(item.visual.edgeId);
				metrics.push(item.metrics);
			},
		},
	) as SigmaParallelEdgeLayer;
	layer.update();
	expect(calls).toEqual([
		'plain',
		'other',
		'shield hovered',
		'hovered',
		'shield selected',
		'selected',
	]);
	expect(picks).toEqual([]);
	const pick = () => layer.getEdgeAtViewportPosition({ x: 10, y: 10 });
	pick();
	pick();
	expect(picks).toEqual(['plain', 'other', 'hovered', 'selected']);
	expect(metrics[0]).toBe(metrics[1]);
	expect(metrics[2]).toBe(metrics[3]);
	expect(metrics[2]!.arrowLength).toBe(metrics[0]!.arrowLength);
	expect(metrics.map((m) => m.lineWidth)).toEqual([4, 4, 6, 6]);
	zoom = 2;
	layer.update();
	expect(metrics.slice(4).map((m) => m.lineWidth)).toEqual([8, 8, 10, 10]);

	state.flowShortcuts.ids = new Set(ids);
	picks.length = calls.length = 0;
	layer.update();
	expect(picks).toEqual([]);
	pick();
	expect(picks).toEqual(['selected']);
	expect(calls).toEqual(['shield selected', 'selected']);
	state.flowShortcuts.hoveredNodeId = 'b';
	picks.length = 0;
	layer.update();
	pick();
	expect(picks).toEqual(['plain', 'other', 'hovered', 'selected']);
});
