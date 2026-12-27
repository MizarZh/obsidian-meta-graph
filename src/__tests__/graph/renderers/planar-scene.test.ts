import Graph from 'graphology';
import { describe, expect, it } from 'vitest';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import { createPlanarScene } from '@/graph/renderers/planar-scene';
import type { PlanarEdgeRoute } from '@/layouts/planar-geometry';

const route: PlanarEdgeRoute = {
	id: 'ab',
	source: 'A',
	target: 'B',
	parallelRouteOwner: 'layout',
	start: { x: 0, y: 0 },
	commands: [
		{ kind: 'line', to: { x: -40, y: 80 } },
		{ kind: 'line', to: { x: 10, y: 20 } },
	],
};

function createGraph() {
	const graph: RuntimeGraph = new Graph({ multi: true });
	for (const [id, point] of [
		['A', route.start],
		['B', route.commands[1]!.to],
	] as const) {
		graph.addNode(id, {
			...point,
			size: 4,
			label: id,
			path: id,
			color: '#000',
			folder: '',
			domains: [],
			tags: [],
		});
	}
	graph.addDirectedEdgeWithKey('ab', 'A', 'B', {
		relation: 'related',
		type: 'arrow',
		size: 1,
		color: '#000',
		hidden: false,
		label: '',
		forceLabel: false,
		lineStyle: 'solid',
	});
	return graph;
}

describe('planar scene', () => {
	it('keeps Network and Free positions live without layout paths', () => {
		const graph = createGraph();
		for (const paths of [undefined, new Map<string, PlanarEdgeRoute>()]) {
			const scene = createPlanarScene(graph, paths);
			expect(scene.graph).toBe(graph);
			expect(scene.routes).toBeUndefined();
			expect(scene.extent).toBeUndefined();
		}
	});

	it('includes outlying bends in fit without changing topology or cropping temporarily hidden paths', () => {
		const graph = createGraph();
		graph.setEdgeAttribute('ab', 'hidden', true);
		const paths = new Map([['ab', route]]);
		const scene = createPlanarScene(graph, paths);
		expect(scene.graph).toBe(graph);
		expect(graph.nodes()).toEqual(['A', 'B']);
		expect(graph.edges()).toEqual(['ab']);
		expect(scene.routes?.get('ab')).toBe(route);
		expect(scene.extent).toEqual({
			x: [-40, 10],
			y: [0, 80],
			center: { x: -15, y: 40 },
			normalizationRatio: 80,
		});
		graph.setEdgeAttribute('ab', 'styleHidden', true);
		const styled = createPlanarScene(graph, paths);
		expect(styled.routes?.get('ab')).toBe(route);
		expect(styled.extent).toEqual({
			x: [0, 10],
			y: [0, 20],
			center: { x: 5, y: 10 },
			normalizationRatio: 20,
		});
	});

	it('preserves valid siblings while discarding a route for a deleted edge', () => {
		const graph = createGraph();
		const scene = createPlanarScene(
			graph,
			new Map([
				['gone', { ...route, id: 'gone' }],
				['ab', route],
			]),
		);
		expect(scene.routes).toEqual(new Map([['ab', route]]));
	});

	const invalid: Partial<PlanarEdgeRoute>[] = [
		{ id: 'other' },
		{ source: 'B' },
		{ target: 'A' },
		{ commands: [] },
		{ start: { x: NaN, y: 0 } },
		{ commands: [{ kind: 'line', to: { x: 0, y: Infinity } }] },
		{
			commands: [
				{
					kind: 'quadratic',
					control: { x: 0, y: 7 },
					to: { x: 10, y: 20 },
				},
			],
		},
		{ arrowSegment: -1 },
		{ arrowSegment: 2 },
		{ labelSegment: 1.5 },
		{ labelSegment: 2 },
	];
	it.each(invalid)(
		'falls back to the original edge for invalid snapshot %j',
		(patch) => {
			const graph = createGraph();
			const scene = createPlanarScene(
				graph,
				new Map([['ab', { ...route, ...patch }]]),
			);
			expect(scene.routes).toBeUndefined();
			expect(scene.extent).toBeUndefined();
			expect(scene.graph.extremities('ab')).toEqual(['A', 'B']);
		},
	);
});
