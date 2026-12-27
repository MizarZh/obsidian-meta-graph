import Graph from 'graphology';
import { describe, expect, it } from 'vitest';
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
	function node(id: string, layer: number, row: number, span = 1) {
		graph.addNode(id);
		grid.cells.set(id, {
			id,
			layer,
			ideal: row,
			order: row,
			span,
			primary: 200 * layer,
			cross: row * 100,
			width: 120,
			height: span * 100 - 60,
		});
	}
	return { graph, grid, node };
}

describe('stable orthogonal track allocation', () => {
	it('reuses the gutter for disjoint turns without squeezing overlapping turns', () => {
		const { graph, grid, node } = fixture();
		for (let i = 0; i < 4; i++) {
			const row = i < 2 ? i : i + 5;
			node('a' + i, 0, row);
			node('b' + i, 1, row + 2);
			graph.addDirectedEdgeWithKey(String(i), 'a' + i, 'b' + i);
		}
		const routes = routeStableFlow(graph, grid, false);
		const turns = [...routes.values()].map((points) => points[1]!.x);
		expect(turns[0]).toBe(turns[2]);
		expect(turns[1]).toBe(turns[3]);
		expect(Math.abs(turns[1]! - turns[0]!)).toBeGreaterThan(60);
	});
	it('separates unrelated departures and arrivals on one row', () => {
		const { graph, grid, node } = fixture();
		node('a', 0, -2);
		node('b', 1, 0);
		node('c', 0, 0);
		node('d', 1, -2);
		graph.addDirectedEdgeWithKey('arrive', 'a', 'b');
		graph.addDirectedEdgeWithKey('leave', 'c', 'd');
		const routes = routeStableFlow(graph, grid, false);
		const arrival = routes.get('arrive')!;
		const departure = routes.get('leave')!;
		expect(arrival.at(-2)!.x).toBeGreaterThan(departure[1]!.x);
		expect(arrival.at(-2)!.y).toBe(0);
		expect(arrival.at(-1)).toEqual({ x: 200, y: 0 });
	});

	it('bypasses two intervening turns regardless of link insertion order', () => {
		const run = (reverse: boolean) => {
			const { graph, grid, node } = fixture();
			node('a', 0, 0);
			node('b', 3, 0);
			node('c', 1, -1);
			node('d', 2, 1);
			const links = [
				['via', 'a', 'b'],
				['up', 'd', 'c'],
				['down', 'c', 'd'],
			] as const;
			for (const [id, a, b] of reverse ? [...links].reverse() : links)
				graph.addDirectedEdgeWithKey(id, a, b);
			const cells = Array.from(grid.cells.values(), (cell) => ({
				...cell,
			}));
			const routes = routeStableFlow(graph, grid, false);
			expect([...grid.cells.values()]).toEqual(cells);
			return routes;
		};
		const routes = run(false);
		expect(routes).toEqual(run(true));
		const via = routes.get('via')!;
		expect(Math.abs(via[2]!.y)).toBeGreaterThan(100);
		expect(via[3]!.y).toBe(via[2]!.y);
	});

	it('keeps long routes in clear strips when a wide frame blocks the midpoint', () => {
		const { graph, grid, node } = fixture();
		node('start', 0, -1);
		node('end', 3, 2);
		node('frame', 1, 0.5, 2);
		graph.addDirectedEdgeWithKey('out', 'start', 'end');
		graph.addDirectedEdgeWithKey('back', 'end', 'start');
		const routes = routeStableFlow(graph, grid, false);
		expect(routes.size).toBe(2);
		for (const path of routes.values()) {
			expect(path[2]!.y).toBe(path[3]!.y);
			expect(Math.abs(path[2]!.y - 50)).toBeGreaterThan(70);
		}
		expect(routes.get('out')![2]!.y).not.toBe(routes.get('back')![2]!.y);
		expect(routes.get('back')![0]).toEqual({ x: 600, y: 200 });
	});
});
