import { describe, expect, it } from 'vitest';
import type { GraphProjection } from '@/core/types';
import {
	GraphologyAdapter,
	getEdgeType,
	type GraphPosition,
	type RuntimeGraph,
} from '@/graph/model/graphology-adapter';
import { assignParallelEdgeLanes } from '@/graph/model/parallel-edges';
import type { PlanarEdgeRoute } from '@/layouts/planar-geometry';
import type { GraphPalette } from '@/graph/styles/graph-styles';
import {
	applyBundledFlowEdges,
	applyCurvedFlowEdges,
	applyElkOrthogonalRoutes,
	applyOrthogonalFlowEdges,
	createBundledFlowRoutes,
	extractElkOrthogonalRoutes,
	toElkDirection,
} from '@/layouts/elk-flow-layout';

const palette: GraphPalette = {
	node: '#111111',
	selected: '#222222',
	edge: '#333333',
	mutedNode: '#555555',
	mutedEdge: '#666666',
	label: '#777777',
	labelBackground: 'rgba(0, 0, 0, 0.8)',
};

const projection: GraphProjection = {
	nodes: [
		{
			id: 'A.md',
			path: 'A.md',
			title: 'A',
			folder: '',
			domains: [],
			tags: [],
		},
		{
			id: 'B.md',
			path: 'B.md',
			title: 'B',
			folder: '',
			domains: [],
			tags: [],
		},
	],
	edges: [],
	rootIds: new Set(['A.md']),
};

function node(path: string, title: string): GraphProjection['nodes'][number] {
	return {
		id: path,
		path,
		title,
		folder: '',
		domains: [],
		tags: [],
	};
}

function expectSingleFlowRoute(
	graph: RuntimeGraph,
	routes: ReadonlyMap<string, PlanarEdgeRoute>,
	id = 'A-to-B',
) {
	expect(graph.nodes()).toEqual(['A.md', 'B.md']);
	expect(graph.edges()).toEqual([id]);
	expect(graph.extremities(id)).toEqual(['A.md', 'B.md']);
	expect(routes.size).toBe(1);
	const route = routes.get(id)!;
	expect(route).toMatchObject({
		id,
		source: 'A.md',
		target: 'B.md',
		parallelRouteOwner: 'layout',
	});
	const points = [route.start, ...route.commands.map(({ to }) => to)];
	expect(route.parallelPath?.points).toEqual(points);
	expect(graph.getNodeAttributes('A.md')).toMatchObject(route.start);
	expect(graph.getNodeAttributes('B.md')).toMatchObject(points.at(-1)!);
	if (id === 'A-to-B') {
		expect(graph.isDirected(id)).toBe(true);
		expect(route.arrowSegment).toBe(route.commands.length - 1);
		expect(route.arrow?.position).toEqual(points.at(-1));
	}
	return { route, points };
}

describe('GraphologyAdapter positions', () => {
	it('maps chevron arrows for each directed line style', () => {
		expect(getEdgeType('solid', true, 'chevron')).toBe('chevron-arrow');
		expect(getEdgeType('dashed', true, 'chevron')).toBe(
			'dashed-chevron-arrow',
		);
		expect(getEdgeType('dotted', true, 'chevron')).toBe(
			'dotted-chevron-arrow',
		);
		expect(getEdgeType('dash-dot', true, 'chevron')).toBe(
			'dash-dot-chevron-arrow',
		);
		expect(getEdgeType('solid', false, 'chevron')).toBe('line');
	});

	it.each([
		['LR', 'RIGHT'],
		['RL', 'LEFT'],
		['TD', 'UP'],
		['DT', 'DOWN'],
	] as const)('maps flow direction %s to ELK %s', (direction, expected) => {
		expect(toElkDirection(direction)).toBe(expected);
	});

	it('uses deterministic initial positions', () => {
		const adapter = new GraphologyAdapter(palette);
		const first = adapter.fromProjection(projection);
		const second = adapter.fromProjection(projection);

		expect(first.getNodeAttributes('A.md')).toMatchObject(
			second.getNodeAttributes('A.md'),
		);
		expect(first.getNodeAttributes('B.md')).toMatchObject(
			second.getNodeAttributes('B.md'),
		);
	});

	it('restores cached positions and fixes existing nodes for layout', () => {
		const positions = new Map<string, GraphPosition>([
			['A.md', { x: 12, y: 34 }],
		]);
		const graph = new GraphologyAdapter(palette).fromProjection(
			projection,
			positions,
		);

		expect(graph.getNodeAttributes('A.md')).toMatchObject({
			x: 12,
			y: 34,
			fixed: true,
		});
		expect(graph.getNodeAttribute('B.md', 'fixed')).toBe(false);
	});

	it.each([true, false])(
		'assigns equivalent lanes on projection and refresh (merge %s)',
		(merge) => {
			const edge = (
				source: string,
				target: string,
				relation: string,
				directed = true,
			) => ({
				id: `${source}-${target}-${relation}`,
				source,
				target,
				directed,
				relation,
				sourcePath: source,
				sourceField: relation,
			});
			const graph = new GraphologyAdapter(palette).fromProjection(
				{
					...projection,
					nodes: [
						...projection.nodes,
						node('C.md', 'C'),
						node('D.md', 'D'),
					],
					hiddenNodeIds: new Set(['C.md']),
					edges: [
						edge('B.md', 'A.md', 'prerequisite'),
						edge('A.md', 'B.md', 'next'),
						edge('A.md', 'B.md', 'other', false),
						edge('B.md', 'A.md', 'related'),
						edge('D.md', 'A.md', 'related'),
						edge('C.md', 'A.md', 'related'),
						edge('A.md', 'C.md', 'related'),
						edge('B.md', 'B.md', 'loop'),
					],
				},
				new Map(),
				merge,
			);
			expect(
				graph.getEdgeAttribute('A.md-B.md-next', 'parallelCount'),
			).toBe(merge ? 3 : 4);
			expect(
				graph.getEdgeAttribute(
					'D.md-A.md-related',
					'parallelDirection',
				),
			).toBe(-1);
			expect(
				graph.getEdgeAttribute('C.md-A.md-related', 'parallelCount'),
			).toBe(1);
			expect(assignParallelEdgeLanes(graph)).toEqual([]);
		},
	);

	it('places new connected nodes away from cached neighbors', () => {
		const positions = new Map<string, GraphPosition>([
			['A.md', { x: 0, y: 0 }],
		]);
		const graph = new GraphologyAdapter(palette).fromProjection(
			{
				...projection,
				edges: [
					{
						id: 'A-to-B',
						source: 'A.md',
						target: 'B.md',
						relation: 'leads-to',
						directed: true,
						sourcePath: 'A.md',
						sourceField: 'leads-to',
					},
				],
			},
			positions,
		);
		const created = graph.getNodeAttributes('B.md');
		const distance = Math.hypot(created.x, created.y);

		expect(distance).toBeGreaterThan(1);
	});

	it('routes a non-horizontal edge through orthogonal bends without changing topology', () => {
		const graph = new GraphologyAdapter(palette).fromProjection({
			...projection,
			edges: [
				{
					id: 'A-to-B',
					source: 'A.md',
					target: 'B.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
			],
		});
		graph.mergeNodeAttributes('A.md', { x: 0, y: 0 });
		graph.mergeNodeAttributes('B.md', { x: 100, y: 80 });

		const { route, points } = expectSingleFlowRoute(
			graph,
			applyOrthogonalFlowEdges(graph),
		);
		expect(graph.getEdgeAttribute('A-to-B', 'type')).toBe('arrow');
		expect(route.parallelPath?.kind).toBe('orthogonal');
		expect(route.arrow?.angle).toBe(0);
		expect(route.labelSegment).toBe(1);
		expect(route.label?.position).toEqual({ x: 50, y: 40 });
		expect(points).toEqual([
			{ x: 0, y: 0 },
			{ x: 50, y: 0 },
			{ x: 50, y: 80 },
			{ x: 100, y: 80 },
		]);
	});

	it('rounds orthogonal corners when radius is set', () => {
		const graph = new GraphologyAdapter(palette).fromProjection({
			...projection,
			edges: [
				{
					id: 'A-to-B',
					source: 'A.md',
					target: 'B.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
			],
		});
		graph.mergeNodeAttributes('A.md', { x: 0, y: 0 });
		graph.mergeNodeAttributes('B.md', { x: 100, y: 80 });

		const { route, points: flowRoutePoints } = expectSingleFlowRoute(
			graph,
			applyOrthogonalFlowEdges(graph, new Map(), 12),
		);
		expect(route.commands.length).toBeGreaterThan(3);
		expect(graph.getEdgeAttribute('A-to-B', 'type')).toBe('arrow');
		expect(route.parallelPath?.kind).toBe('rounded');
		expect(
			flowRoutePoints.some(
				(point, index) =>
					index > 0 &&
					Math.abs(point.x - flowRoutePoints[index - 1]!.x) > 0.001 &&
					Math.abs(point.y - flowRoutePoints[index - 1]!.y) > 0.001,
			),
		).toBe(true);
	});

	it('creates deterministic curved segments for direct Flow edges', () => {
		const graph = new GraphologyAdapter(palette).fromProjection({
			...projection,
			edges: [
				{
					id: 'A-to-B',
					source: 'A.md',
					target: 'B.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
			],
		});
		graph.mergeNodeAttributes('A.md', { x: 0, y: 0 });
		graph.mergeNodeAttributes('B.md', { x: 160, y: 0 });

		const base = new Map([
			[
				'A-to-B',
				[
					{ x: 0, y: 0 },
					{ x: 160, y: 0 },
				],
			],
		]);
		const { route, points } = expectSingleFlowRoute(
			graph,
			applyCurvedFlowEdges(graph, base, 'LR'),
		);
		expect(applyCurvedFlowEdges(graph, base, 'LR').get('A-to-B')).toEqual(
			route,
		);
		expect(route.commands).toHaveLength(8);
		expect(graph.getEdgeAttribute('A-to-B', 'type')).toBe('arrow');
		expect(route.parallelPath).toMatchObject({
			kind: 'curve',
			direction: 'LR',
		});
		expect(points[0]).toEqual({ x: 0, y: 0 });
		expect(points.at(-1)).toEqual({ x: 160, y: 0 });
		expect(points[4]!.y).not.toBe(0);
		expect(
			points.some(
				(point, index) =>
					index > 0 &&
					Math.abs(point.x - points[index - 1]!.x) > 0.001 &&
					Math.abs(point.y - points[index - 1]!.y) > 0.001,
			),
		).toBe(true);
	});

	it('shares bundled flow channels and keeps labels on target branches', () => {
		const bundledProjection: GraphProjection = {
			...projection,
			nodes: [node('A.md', 'A'), node('B.md', 'B'), node('C.md', 'C')],
			edges: [
				{
					id: 'A-to-B',
					source: 'A.md',
					target: 'B.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
				{
					id: 'A-to-C',
					source: 'A.md',
					target: 'C.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
			],
		};
		const graph = new GraphologyAdapter(
			palette,
			undefined,
			undefined,
			[],
			[
				{
					id: 'flow-label',
					field: 'relation',
					value: 'leads-to',
					color: '#333333',
					size: 1.5,
					lineStyle: 'solid',
					label: 'Leads to',
					showLabel: true,
					hidden: false,
				},
			],
		).fromProjection(bundledProjection);
		graph.mergeNodeAttributes('A.md', { x: 0, y: 0 });
		graph.mergeNodeAttributes('B.md', { x: 200, y: -60 });
		graph.mergeNodeAttributes('C.md', { x: 200, y: 60 });

		const routes = createBundledFlowRoutes(graph, new Map(), 'LR');
		graph.setEdgeAttribute('A-to-C', 'hidden', true);
		expect(createBundledFlowRoutes(graph, new Map(), 'LR')).toEqual(routes);
		graph.setEdgeAttribute('A-to-C', 'hidden', false);
		const firstRoute = routes.get('A-to-B');
		const secondRoute = routes.get('A-to-C');
		expect(firstRoute?.[0]).toEqual(secondRoute?.[0]);
		expect(firstRoute?.[1]?.y).toBe(secondRoute?.[1]?.y);
		expect(firstRoute?.[2]?.y).toBe(secondRoute?.[2]?.y);
		expect(firstRoute?.[3]?.y).not.toBe(secondRoute?.[3]?.y);

		const paths = applyBundledFlowEdges(graph, routes);
		expect(graph.order).toBe(3);
		expect(graph.size).toBe(2);
		expect(paths.size).toBe(2);
		for (const { id, source, target } of bundledProjection.edges) {
			expect(graph.extremities(id)).toEqual([source, target]);
			expect(graph.getEdgeAttributes(id)).toMatchObject({
				label: 'Leads to',
				forceLabel: true,
				type: 'arrow',
			});
			const path = paths.get(id)!;
			const branch = routes.get(id)!;
			expect(path.commands.slice(0, 4).map(({ to }) => to)).toEqual(
				branch,
			);
			expect(path.labelSegment).toBe(3);
			expect(path.label?.position).toEqual({
				x: branch[3]!.x,
				y: (branch[2]!.y + branch[3]!.y) / 2,
			});
			expect(path.arrowSegment).toBe(4);
			expect(graph.getNodeAttributes(target)).toMatchObject(
				path.arrow!.position,
			);
		}
	});

	it('rounds bundled corners when radius is set', () => {
		const graph = new GraphologyAdapter(palette).fromProjection({
			...projection,
			edges: [
				{
					id: 'A-to-B',
					source: 'A.md',
					target: 'B.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
			],
		});
		graph.mergeNodeAttributes('A.md', { x: 0, y: 0 });
		graph.mergeNodeAttributes('B.md', { x: 200, y: 0 });

		const paths = applyBundledFlowEdges(
			graph,
			new Map([
				[
					'A-to-B',
					[
						{ x: 60, y: 0 },
						{ x: 60, y: 100 },
						{ x: 140, y: 100 },
						{ x: 140, y: 0 },
					],
				],
			]),
			12,
		);

		const { route, points } = expectSingleFlowRoute(graph, paths);
		expect(route.commands.length).toBeGreaterThan(5);
		expect(graph.getEdgeAttribute('A-to-B', 'type')).toBe('arrow');
		expect(route.parallelPath?.kind).toBe('rounded');
		expect(points).not.toContainEqual({ x: 60, y: 100 });
		expect(route.labelSegment).toBe(route.commands.length - 2);
	});

	it('does not merge unrelated many-to-many crossings', () => {
		const graph = new GraphologyAdapter(palette).fromProjection({
			...projection,
			nodes: [
				node('A.md', 'A'),
				node('C.md', 'C'),
				node('B.md', 'B'),
				node('D.md', 'D'),
			],
			edges: [
				{
					id: 'A-to-B',
					source: 'A.md',
					target: 'B.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
				{
					id: 'C-to-D',
					source: 'C.md',
					target: 'D.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'C.md',
					sourceField: 'leads-to',
				},
			],
		});
		graph.mergeNodeAttributes('A.md', { x: 0, y: -60 });
		graph.mergeNodeAttributes('C.md', { x: 0, y: 60 });
		graph.mergeNodeAttributes('B.md', { x: 200, y: -60 });
		graph.mergeNodeAttributes('D.md', { x: 200, y: 60 });

		const routes = createBundledFlowRoutes(graph, new Map(), 'LR');
		const firstRoute = routes.get('A-to-B');
		const secondRoute = routes.get('C-to-D');

		expect(firstRoute?.[1]?.y).not.toBe(secondRoute?.[1]?.y);
	});

	it('keeps independent fan bundles in separate corridors', () => {
		const graph = new GraphologyAdapter(palette).fromProjection({
			...projection,
			nodes: [
				node('A.md', 'A'),
				node('D.md', 'D'),
				node('B.md', 'B'),
				node('C.md', 'C'),
				node('E.md', 'E'),
				node('F.md', 'F'),
			],
			edges: [
				{
					id: 'A-to-B',
					source: 'A.md',
					target: 'B.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
				{
					id: 'A-to-C',
					source: 'A.md',
					target: 'C.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
				{
					id: 'D-to-E',
					source: 'D.md',
					target: 'E.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'D.md',
					sourceField: 'leads-to',
				},
				{
					id: 'D-to-F',
					source: 'D.md',
					target: 'F.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'D.md',
					sourceField: 'leads-to',
				},
			],
		});
		graph.mergeNodeAttributes('A.md', { x: 0, y: -100 });
		graph.mergeNodeAttributes('D.md', { x: 0, y: 100 });
		graph.mergeNodeAttributes('B.md', { x: 240, y: -50 });
		graph.mergeNodeAttributes('C.md', { x: 240, y: 50 });
		graph.mergeNodeAttributes('E.md', { x: 240, y: -250 });
		graph.mergeNodeAttributes('F.md', { x: 240, y: -150 });

		const routes = createBundledFlowRoutes(graph, new Map(), 'LR');
		expect(routes.get('A-to-B')?.[1]?.y).toBe(routes.get('A-to-C')?.[1]?.y);
		expect(routes.get('D-to-E')?.[1]?.y).not.toBe(
			routes.get('A-to-B')?.[1]?.y,
		);
	});

	it('bundles fan-in edges by their shared target', () => {
		const graph = new GraphologyAdapter(palette).fromProjection({
			...projection,
			nodes: [node('A.md', 'A'), node('B.md', 'B'), node('C.md', 'C')],
			edges: [
				{
					id: 'A-to-B',
					source: 'A.md',
					target: 'B.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
				{
					id: 'C-to-B',
					source: 'C.md',
					target: 'B.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'C.md',
					sourceField: 'leads-to',
				},
			],
		});
		graph.mergeNodeAttributes('A.md', { x: 0, y: -60 });
		graph.mergeNodeAttributes('C.md', { x: 0, y: 60 });
		graph.mergeNodeAttributes('B.md', { x: 200, y: 0 });

		const routes = createBundledFlowRoutes(graph, new Map(), 'LR');
		expect(routes.get('A-to-B')?.[1]?.y).toBe(routes.get('C-to-B')?.[1]?.y);
		expect(routes.get('A-to-B')?.[0]?.y).not.toBe(
			routes.get('C-to-B')?.[0]?.y,
		);
	});

	it('uses ELK section points for orthogonal segments', () => {
		const graph = new GraphologyAdapter(palette).fromProjection({
			...projection,
			edges: [
				{
					id: 'A-to-B',
					source: 'A.md',
					target: 'B.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
			],
		});
		graph.mergeNodeAttributes('A.md', { x: 0, y: 0 });
		graph.mergeNodeAttributes('B.md', { x: 200, y: 100 });

		const paths = applyElkOrthogonalRoutes(graph, [
			{
				id: 'A-to-B',
				sources: ['A.md'],
				targets: ['B.md'],
				sections: [
					{
						id: 'section',
						startPoint: { x: 60, y: 0 },
						bendPoints: [
							{ x: 120, y: 0 },
							{ x: 120, y: 100 },
						],
						endPoint: { x: 140, y: 100 },
					},
				],
			},
		]);

		const { points } = expectSingleFlowRoute(graph, paths);
		expect(points).toEqual([
			{ x: 0, y: 0 },
			{ x: 60, y: 0 },
			{ x: 120, y: 0 },
			{ x: 120, y: 100 },
			{ x: 140, y: 100 },
			{ x: 200, y: 100 },
		]);
	});

	it('reuses cached ELK routes when link styles change', () => {
		const edgeProjection: GraphProjection = {
			...projection,
			edges: [
				{
					id: 'A-to-B',
					source: 'A.md',
					target: 'B.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
			],
		};
		const routes = extractElkOrthogonalRoutes([
			{
				id: 'A-to-B',
				sources: ['A.md'],
				targets: ['B.md'],
				sections: [
					{
						id: 'section',
						startPoint: { x: 60, y: 0 },
						bendPoints: [{ x: 120, y: 60 }],
						endPoint: { x: 140, y: 100 },
					},
				],
			},
		]);
		const graph = new GraphologyAdapter(
			palette,
			undefined,
			undefined,
			[],
			[
				{
					id: 'styled',
					field: 'relation',
					value: 'leads-to',
					color: '#ff0000',
					size: 4,
					lineStyle: 'dashed',
					label: 'Styled',
					showLabel: true,
					hidden: false,
				},
			],
		).fromProjection(edgeProjection);
		graph.mergeNodeAttributes('A.md', { x: 0, y: 0 });
		graph.mergeNodeAttributes('B.md', { x: 200, y: 100 });

		const { route, points } = expectSingleFlowRoute(
			graph,
			applyOrthogonalFlowEdges(graph, routes),
		);
		expect(points.slice(1, 4)).toEqual([
			{ x: 60, y: 0 },
			{ x: 120, y: 0 },
			{ x: 120, y: 60 },
		]);
		expect(route.labelSegment).toBe(
			Math.floor((route.commands.length - 1) / 2),
		);
		expect(route.label).toBeDefined();
		expect(graph.getEdgeAttributes('A-to-B')).toMatchObject({
			type: 'dashed-arrow',
			color: '#ff0000',
			size: 4,
			lineStyle: 'dashed',
			label: 'Styled',
			forceLabel: true,
		});
		expect(
			graph
				.mapEdges((_edge, attributes) => attributes.forceLabel)
				.filter(Boolean),
		).toHaveLength(1);
	});

	it('keeps related edges visible and undirected in orthogonal flow', () => {
		const relatedProjection: GraphProjection = {
			...projection,
			edges: [
				{
					id: 'A-related-B',
					source: 'A.md',
					target: 'B.md',
					relation: 'related',
					directed: false,
					sourcePath: 'A.md',
					sourceField: 'related',
				},
			],
		};
		const graph = new GraphologyAdapter(
			palette,
			undefined,
			undefined,
			[],
			[
				{
					id: 'related-style',
					field: 'relation',
					value: 'related',
					color: '#00ffff',
					size: 3,
					lineStyle: 'dotted',
					label: 'Related',
					showLabel: true,
					hidden: false,
				},
			],
		).fromProjection(relatedProjection);
		graph.mergeNodeAttributes('A.md', { x: 0, y: 0 });
		graph.mergeNodeAttributes('B.md', { x: 200, y: 100 });

		const paths = applyOrthogonalFlowEdges(
			graph,
			new Map([
				[
					'A-related-B',
					[
						{ x: 80, y: 0 },
						{ x: 80, y: 100 },
					],
				],
			]),
		);

		const { route, points } = expectSingleFlowRoute(
			graph,
			paths,
			'A-related-B',
		);
		expect(route.arrow).toBeUndefined();
		expect(route.arrowSegment).toBeUndefined();
		expect(points.slice(1, -1)).toEqual([
			{ x: 80, y: 0 },
			{ x: 80, y: 100 },
		]);
		expect(route.labelSegment).toBe(1);
		expect(route.label?.position).toEqual({ x: 80, y: 50 });
		graph.forEachEdge((edge, attributes) => {
			expect(graph.isUndirected(edge)).toBe(true);
			expect(attributes.type).toBe('dotted');
			expect(attributes.hidden).toBe(false);
			expect(attributes.color).toBe('#00ffff');
			expect(attributes.size).toBe(3);
		});
		expect(
			graph
				.mapEdges((_edge, attributes) => attributes.label)
				.filter(Boolean),
		).toEqual(['Related']);
	});
});
