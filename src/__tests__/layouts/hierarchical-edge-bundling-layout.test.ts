import { describe, expect, it } from 'vitest';
import type { ChartGroupDefinition, GraphProjection } from '@/core/types';
import { GraphologyAdapter } from '@/graph/model/graphology-adapter';
import { isCanvasParallelEdge } from '@/graph/renderers/sigma/sigma-parallel-edge-policy';
import type { GraphPalette } from '@/graph/styles/graph-styles';
import {
	HierarchicalEdgeBundlingLayout,
	getRadialLabelPlacement,
} from '@/layouts/hierarchical-edge-bundling-layout';

const palette: GraphPalette = {
	node: '#111111',
	selected: '#222222',
	edge: '#333333',
	mutedNode: '#555555',
	mutedEdge: '#666666',
	label: '#777777',
	labelBackground: 'rgba(0, 0, 0, 0.8)',
};

describe('HierarchicalEdgeBundlingLayout', () => {
	it('places notes radially and keeps the styled logical edge intact', async () => {
		const graph = new GraphologyAdapter(palette).fromProjection(projection);

		await new HierarchicalEdgeBundlingLayout().apply(graph);

		expect(graph.order).toBe(projection.nodes.length);
		expect(graph.edges()).toEqual(['A-to-B']);
		expect(graph.isDirected('A-to-B')).toBe(true);
		expect(graph.getEdgeAttributes('A-to-B')).toMatchObject({
			type: 'arrow',
			parallelRouteOwner: 'layout',
		});
		expect(graph.getNodeAttribute('Topics/A.md', 'fixed')).toBe(true);
		expect(graph.getNodeAttribute('Topics/B.md', 'fixed')).toBe(true);
		expect(graph.getNodeAttribute('Topics/A.md', 'labelRotation')).toEqual(
			expect.any(Number),
		);
		expect(graph.getNodeAttribute('Topics/A.md', 'labelDirection')).toEqual(
			expect.any(Number),
		);
	});

	it('retains arrow and label geometry for later visibility changes', async () => {
		const graph = new GraphologyAdapter(palette).fromProjection(projection);
		graph.mergeEdgeAttributes('A-to-B', {
			hidden: true,
			label: '',
			forceLabel: false,
			color: '#ff0088',
		});
		const layout = new HierarchicalEdgeBundlingLayout();
		await layout.apply(graph);

		expect(graph.getEdgeAttributes('A-to-B')).toMatchObject({
			hidden: true,
			label: '',
			forceLabel: false,
			color: '#ff0088',
		});
		const route = layout.getEdgeRoutes().get('A-to-B')!;
		expect(route.commands.length).toBeGreaterThan(2);
		expect(route.arrowSegment).toBe(route.commands.length - 1);
		expect(route.arrow?.position).toEqual(route.commands.at(-1)?.to);
		expect(route.labelSegment).toBe(
			Math.floor((route.commands.length - 1) / 2),
		);
		expect(route.label?.angle).toEqual(expect.any(Number));
	});

	it('keeps parallel links on their layout-owned bundled paths', async () => {
		const graph = new GraphologyAdapter(palette).fromProjection({
			...projection,
			edges: [
				...projection.edges,
				{
					...projection.edges[0]!,
					id: 'A-related-B',
					relation: 'related',
					directed: false,
				},
			],
		});

		const layout = new HierarchicalEdgeBundlingLayout();
		await layout.apply(graph);

		const routes = layout.getEdgeRoutes();
		expect(routes.size).toBe(2);
		expect(graph.size).toBe(2);
		expect(graph.isUndirected('A-related-B')).toBe(true);
		expect(routes.get('A-related-B')?.arrow).toBeUndefined();
		expect(routes.get('A-related-B')?.arrowSegment).toBeUndefined();
		graph.forEachEdge((_id, attributes, source, target) => {
			expect(attributes.parallelRouteOwner).toBe('layout');
			expect(attributes.parallelCount).toBe(2);
			expect(isCanvasParallelEdge(attributes, [source, target])).toBe(
				false,
			);
		});
		expect(routes.get('A-to-B')?.commands).not.toEqual(
			routes.get('A-related-B')?.commands,
		);
	});

	it('keeps labels radial and readable around the circle', () => {
		expect(getRadialLabelPlacement(0)).toMatchObject({
			rotation: Math.PI / 2,
			direction: 1,
		});
		expect(getRadialLabelPlacement(Math.PI / 2)).toMatchObject({
			rotation: 0,
			direction: 1,
		});
		expect(getRadialLabelPlacement(Math.PI)).toMatchObject({
			rotation: -Math.PI / 2,
			direction: 1,
		});
		expect(getRadialLabelPlacement((Math.PI * 3) / 2)).toMatchObject({
			rotation: 0,
			direction: -1,
		});
	});

	it('uses groups as the first hierarchy level', async () => {
		const graph = new GraphologyAdapter(palette).fromProjection(projection);
		const groups: ChartGroupDefinition[] = [
			group('group-b'),
			group('group-a'),
		];
		const layout = new HierarchicalEdgeBundlingLayout(
			1,
			'path',
			'asc',
			groups,
			new Map([
				['Topics/B.md', 'group-b'],
				['Topics/A.md', 'group-a'],
			]),
		);

		await layout.apply(graph);

		expect(layout.getGroupGeometries().map((item) => item.groupId)).toEqual(
			['group-b', 'group-a'],
		);
		expect(graph.getNodeAttributes('Topics/A.md')).not.toMatchObject(
			graph.getNodeAttributes('Topics/B.md'),
		);
	});

	it('expands angular and radial group bounds with padding', async () => {
		const ownership = new Map([
			['Topics/A.md', 'group-a'],
			['Topics/B.md', 'group-a'],
		]);
		const compact = new HierarchicalEdgeBundlingLayout(
			1,
			'path',
			'asc',
			[{ ...group('group-a'), padding: 0 }],
			ownership,
		);
		const spacious = new HierarchicalEdgeBundlingLayout(
			1,
			'path',
			'asc',
			[{ ...group('group-a'), padding: 5 }],
			ownership,
		);

		await compact.apply(
			new GraphologyAdapter(palette).fromProjection(projection),
		);
		await spacious.apply(
			new GraphologyAdapter(palette).fromProjection(projection),
		);

		const compactGeometry = compact.getGroupGeometries()[0];
		const spaciousGeometry = spacious.getGroupGeometries()[0];
		expect(spaciousGeometry?.startAngle).toBeLessThan(
			compactGeometry?.startAngle ?? 0,
		);
		expect(spaciousGeometry?.endAngle).toBeGreaterThan(
			compactGeometry?.endAngle ?? 0,
		);
		expect(spaciousGeometry?.innerRadius).toBeLessThan(
			compactGeometry?.innerRadius ?? 0,
		);
		expect(spaciousGeometry?.outerRadius).toBeGreaterThan(
			compactGeometry?.outerRadius ?? 0,
		);
	});
});

function group(id: string): ChartGroupDefinition {
	return {
		id,
		name: id,
		color: '#7c6ff0',
		mode: 'manual',
		padding: 0.32,
	};
}

const projection: GraphProjection = {
	nodes: [
		{
			id: 'Topics/A.md',
			path: 'Topics/A.md',
			title: 'A',
			folder: 'Topics',
			domains: [],
			tags: [],
		},
		{
			id: 'Topics/B.md',
			path: 'Topics/B.md',
			title: 'B',
			folder: 'Topics',
			domains: [],
			tags: [],
		},
	],
	edges: [
		{
			id: 'A-to-B',
			source: 'Topics/A.md',
			target: 'Topics/B.md',
			relation: 'leads-to',
			directed: true,
			sourcePath: 'Topics/A.md',
			sourceField: 'leads-to',
		},
	],
	rootIds: new Set(['Topics/A.md']),
};
