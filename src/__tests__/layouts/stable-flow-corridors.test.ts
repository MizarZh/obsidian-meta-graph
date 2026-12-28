import Graph from 'graphology';
import { expect, it } from 'vitest';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import type { StableFlowGrid } from '@/layouts/stable-flow-grid';
import { routeStableFlow } from '@/layouts/stable-flow-routes';

function fixture() {
	const graph: RuntimeGraph = new Graph({ multi: true });
	const grid: StableFlowGrid = {
		cells: new Map(),
		gutters: [100, 300, 500, 700],
		step: 100,
		layerGap: 80,
		laneGap: 60,
		minSpacing: 100,
		point: (x, y) => ({ x, y }),
		groups: [],
		conflictCount: 0,
	};
	function node(
		id: string,
		layer: number,
		cross: number,
		branch: number,
		span = 1,
	) {
		graph.addNode(id);
		grid.cells.set(id, {
			id,
			layer,
			cross,
			branch,
			span,
			ideal: 0,
			order: 0,
			primary: layer * 200,
			width: 120,
			height: span * 100 - 60,
		});
	}
	return { graph, grid, node };
}
function route(obstacleLayer: number, span: number, branch: number) {
	const { graph, grid, node } = fixture();
	node('a', 0, 0, 0);
	node('b', 2, 100, 1);
	node('obstacle', obstacleLayer, 50, branch, span);
	graph.addDirectedEdgeWithKey('link', 'a', 'b');
	return routeStableFlow(graph, grid, false).get('link')![2]!.y;
}

it('keeps half-step transit lanes outside intermediate frames only', () => {
	expect(route(3, 3, 2)).toBe(50);
	expect(Math.abs(route(1, 3, 2) - 50)).toBeGreaterThanOrEqual(150);
});
it('prefers a wider gap beside an unrelated branch', () => {
	expect(Math.abs(route(1, 1, 0) - 50)).toBe(50);
	expect(Math.abs(route(1, 1, 2) - 50)).toBe(100);
});

it('keeps the middle of a long curved branch crossing in its gutter', () => {
	const { graph, grid, node } = fixture();
	node('a', 0, 0, 0);
	node('b', 1, 1000, 1);
	node('other', 0, 250, 2);
	graph.addDirectedEdgeWithKey('link', 'b', 'a');
	const points = routeStableFlow(graph, grid, true).get('link')!;
	expect(points[0]).toEqual({ x: 200, y: 1000 });
	expect(points.at(-1)).toEqual({ x: 0, y: 0 });
	expect(points.some((p) => p.x > 0 && p.x < 100 && p.y > 0)).toBe(true);
	const middle = points.filter((p) => p.y >= 40 && p.y <= 960);
	expect(middle.length).toBeGreaterThanOrEqual(2);
	expect(middle.every((p) => p.x === 100)).toBe(true);
});
