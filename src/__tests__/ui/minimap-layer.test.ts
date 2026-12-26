import { describe, it, vi, expect } from 'vitest';
import Graph from 'graphology';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import { MinimapLayer } from '@/ui/workspace/minimap-layer';
import { syncWorkspaceRuntimeGraphVisibility } from '@/ui/workspace/runtime-graph';

function fixture() {
	const graph: RuntimeGraph = new Graph();
	for (const [id, x] of [
		['a', 0],
		['b', 10],
	] as const) {
		graph.addNode(id, {
			label: id,
			path: id,
			x,
			y: 0,
			size: 1,
			color: 'blue',
			folder: '',
			tags: [],
			domains: [],
		});
	}
	graph.addEdge('a', 'b', {
		relation: 'related',
		type: 'line',
		size: 1,
		color: 'red',
		hidden: false,
		label: '',
		forceLabel: false,
		lineStyle: 'solid',
	});
	const context = {
		setTransform: vi.fn(),
		clearRect: vi.fn(),
		beginPath: vi.fn(),
		moveTo: vi.fn(),
		lineTo: vi.fn(),
		stroke: vi.fn(),
		arc: vi.fn(),
		fill: vi.fn(),
	};
	const layer = new MinimapLayer({
		getContext: () => context,
	} as unknown as HTMLCanvasElement);
	const draw = (current = graph, ratio = 1, color = 'gray') =>
		layer.update(current, 180, 120, 180 * ratio, 120 * ratio, color);
	return { graph, context, layer, draw };
}
describe('minimap base layer', () => {
	it('skips graph scans between mutations and batches layout and style changes', () => {
		const { graph, draw } = fixture();
		const nodes = vi.spyOn(graph, 'forEachNode'),
			edges = vi.spyOn(graph, 'forEachEdge');
		expect(draw()).toBe(true);
		for (let i = 0; i < 10; i++) expect(draw()).toBe(false);
		expect(nodes).toHaveBeenCalledTimes(1);
		expect(edges).toHaveBeenCalledTimes(1);
		graph.setNodeAttribute('a', 'color', 'green');
		graph.setNodeAttribute('b', 'x', 20);
		expect(draw()).toBe(true);
		graph.updateEachNodeAttributes((_id, a) => ({ ...a, y: 1 }));
		expect(draw()).toBe(true);
		expect(draw(graph, 2)).toBe(true);
		expect(draw(graph, 2, 'black')).toBe(true);
		expect(draw(graph, 2, 'black')).toBe(false);
	});
	it('sees silent timeline changes without changing the map bounds', () => {
		const { graph, layer, context, draw } = fixture();
		draw();
		const before = layer.project!({ x: 0, y: 0 });
		context.arc.mockClear();
		context.lineTo.mockClear();
		const projection = {
			nodes: [],
			edges: [],
			rootIds: new Set<string>(),
			hiddenNodeIds: new Set(['b']),
		};
		syncWorkspaceRuntimeGraphVisibility(graph, projection);
		expect(draw()).toBe(true);
		expect(context.arc).toHaveBeenCalledTimes(1);
		expect(context.lineTo).not.toHaveBeenCalled();
		expect(layer.project!({ x: 0, y: 0 })).toEqual(before);
		syncWorkspaceRuntimeGraphVisibility(graph, projection);
		expect(draw()).toBe(false);
		projection.hiddenNodeIds.clear();
		syncWorkspaceRuntimeGraphVisibility(graph, projection);
		expect(draw()).toBe(true);
		expect(context.lineTo).toHaveBeenCalledTimes(1);
	});
	it('drops stale transforms and detaches listeners on replacement and disposal', () => {
		const { graph, draw, layer } = fixture();
		const second = fixture().graph;
		draw();
		graph.clear();
		expect(draw()).toBe(true);
		expect(layer.project).toBeUndefined();
		expect(draw(second)).toBe(true);
		expect(graph.listenerCount('nodeAttributesUpdated')).toBe(0);
		expect(second.listenerCount('nodeAttributesUpdated')).toBe(1);
		layer.dispose();
		expect(second.listenerCount('nodeAttributesUpdated')).toBe(0);
	});
});
