import { expect, it, vi } from 'vitest';
import { SigmaParallelEdgeLayer } from '@/graph/renderers/sigma/sigma-parallel-edge-layer';
import type { EdgeVisualMetrics } from '@/graph/renderers/sigma/sigma-edge-visual-metrics';

vi.mock('sigma', () => ({ default: class {} }));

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
	expect(picks).toEqual(['selected']);
	expect(calls).toEqual(['shield selected', 'selected']);
	state.flowShortcuts.hoveredNodeId = 'b';
	picks.length = 0;
	layer.update();
	expect(picks).toEqual(['plain', 'other', 'hovered', 'selected']);
});
