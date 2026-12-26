import Graph from 'graphology';
import { describe, expect, it } from 'vitest';
import type {
	RuntimeEdgeAttributes,
	RuntimeGraph,
	RuntimeNodeAttributes,
} from '@/graph/model/graphology-adapter';
import type { GraphPalette } from '@/graph/styles/graph-styles';
import type { PlanarEdgeRoute } from '@/layouts/planar-geometry';
import {
	createG6StylePatch,
	resolveG6LabelVisibilityFromIndex,
	resolveG6LabelVisibility,
	toG6Data,
} from '@/graph/renderers/g6/g6-data';
import {
	createG6InteractionStyles,
	G6_INTERACTION_STATE,
	resolveG6LineDash,
	resolveG6NodeType,
} from '@/graph/renderers/g6/g6-styles';

describe('G6 data adapter', () => {
	it('allows all nine titles in a small neighborhood at default density without overriding caps', () => {
		const index = {
			nodeIdsByPriority: Array.from({ length: 9 }, (_, i) => String(i)),
			edgeIds: [],
			forcedEdgeIds: [],
		};
		const count = (labelDensity: number, nodeCapacity?: number) =>
			resolveG6LabelVisibilityFromIndex(index, {
				labelDensity,
				nodeCapacity,
				forceLabels: false,
			}).nodeIds.size;
		expect(count(0.8)).toBe(9);
		expect(count(0.8, 4)).toBe(4);
		expect(count(0.5)).toBe(5);
		expect(count(0)).toBe(0);
	});

	it.each([0.1, 0.5, 3])(
		'scales every edge emphasis from base width %s',
		(width) => {
			for (const scale of [0.25, 1, 4]) {
				const styles = createG6InteractionStyles(TEST_PALETTE, {
					geometry: scale,
					label: 1,
					screen: 1 / scale,
				});
				const datum = { style: { lineWidth: width * scale } };
				for (const [state, factor] of [
					[G6_INTERACTION_STATE.connected, 1.5],
					[G6_INTERACTION_STATE.hovered, 2],
					[G6_INTERACTION_STATE.selected, 2],
				] as const) {
					expect(
						evaluateStateStyle(styles.edge.state?.[state], datum)
							.lineWidth,
					).toBeCloseTo(width * scale * factor);
				}
			}
		},
	);

	it.each([0.1, 0.5, 1, 1.7, 3])(
		'preserves configured edge width %s with independent picking',
		(size) => {
			const graph = createRuntimeGraph();
			graph.setEdgeAttribute('A-to-B', 'size', size);
			for (const geometry of [0.25, 1, 4]) {
				const data = toG6Data(graph, { geometry, label: 1, screen: 1 });
				const style = data.edges.find(
					(edge) => edge.id === 'A-to-B',
				)!.style;
				expect(style.lineWidth).toBeCloseTo(size * geometry);
				expect(
					Number(style.lineWidth) +
						Number(style.increasedLineWidthForHitTesting),
				).toBeGreaterThanOrEqual(8);
			}
		},
	);

	it('maps runtime nodes and styles to minimal G6 data', () => {
		const data = toG6Data(createRuntimeGraph());

		expect(data.nodes[0]).toMatchObject({
			id: 'A.md',
			type: 'rect',
			style: {
				x: 10,
				y: 20,
				size: 16,
				fill: '#112233',
				opacity: 0.5,
				visibility: 'visible',
				labelText: 'A',
			},
		});
		expect(data.nodes[1]).toMatchObject({
			id: 'B.md',
			type: 'circle',
			style: { visibility: 'hidden' },
		});
	});

	it('maps edge direction, patterns, arrows, and logical identity', () => {
		const data = toG6Data(createRuntimeGraph());

		expect(data.edges[0]).toMatchObject({
			id: 'A-to-B',
			source: 'A.md',
			target: 'B.md',
			type: 'quadratic',
			style: {
				stroke: '#445566',
				lineWidth: 3,
				lineDash: [8, 6],
				controlPoints: [],
				radius: 0,
				labelPlacement: 'center',
				labelAutoRotate: true,
				opacity: 0.75,
				endArrow: true,
				endArrowType: 'vee',
				endArrowSize: [10.125, 12.375],
				label: true,
				labelText: 'Leads to',
				curveOffset: -15,
			},
		});
		expect(data.nodes[0]?.data).toEqual({ flowTextBox: false });
		expect(data.edges[0]).not.toHaveProperty('data');
		expect(data.edges[1]).toMatchObject({
			id: 'B-related-A',
			style: {
				lineDash: [2, 4],
				controlPoints: [],
				endArrow: false,
				label: false,
			},
		});
	});

	it('creates updateData-compatible style patches for changed ids', () => {
		const graph = createRuntimeGraph();
		graph.mergeNodeAttributes('A.md', {
			type: 'star',
			color: '#abcdef',
			hidden: true,
		});
		graph.mergeEdgeAttributes('A-to-B', {
			color: '#fedcba',
			lineStyle: 'dash-dot',
			hidden: true,
		});

		const patch = createG6StylePatch(graph, {
			nodeIds: ['A.md', 'missing'],
			edgeIds: ['A-to-B', 'missing'],
		});

		expect(patch.nodes).toHaveLength(1);
		expect(patch.nodes[0]).toMatchObject({
			id: 'A.md',
			type: 'star',
			style: {
				fill: '#abcdef',
				visibility: 'hidden',
			},
		});
		expect(patch.edges).toHaveLength(1);
		expect(patch.edges[0]).toMatchObject({
			id: 'A-to-B',
			type: 'quadratic',
			style: {
				stroke: '#fedcba',
				lineDash: [8, 4, 2, 4],
				visibility: 'hidden',
			},
		});
	});

	it('omits routed bend nodes from complete data and incremental patches', () => {
		const graph = createRuntimeGraph();
		const bendNodeId = '__flow-bend__logical-A-B__1';
		graph.addNode(bendNodeId, {
			label: 'Bend',
			x: 20,
			y: 30,
			size: 1,
			color: '#000000',
			path: '',
			folder: '',
			domains: [],
			tags: [],
			isBend: true,
		});
		const edgeRoutes = new Map<string, PlanarEdgeRoute>([
			[
				'logical-A-B',
				{
					id: 'logical-A-B',
					source: 'A.md',
					target: 'B.md',
					start: { x: 10, y: 20 },
					commands: [
						{ kind: 'line', to: { x: 20, y: 30 } },
						{ kind: 'line', to: { x: 30, y: 40 } },
					],
					parallelRouteOwner: 'layout',
				},
			],
		]);
		const visualScale = { geometry: 1, label: 1, screen: 1 };
		const labelVisibility = resolveG6LabelVisibility(graph, {
			labelDensity: 1,
			forceLabels: false,
		});
		const labelStyles = {
			node: { labelFontSize: 9 },
			edge: { labelFontSize: 9 },
		};

		const data = toG6Data(
			graph,
			visualScale,
			labelVisibility,
			labelStyles,
			undefined,
			edgeRoutes,
		);
		const stylePatch = createG6StylePatch(
			graph,
			{ nodeIds: graph.nodes(), edgeIds: graph.edges() },
			visualScale,
			labelVisibility,
			labelStyles,
			undefined,
			edgeRoutes,
		);
		expect(data.nodes.map(({ id }) => id)).not.toContain(bendNodeId);
		expect(stylePatch.nodes.map(({ id }) => id)).not.toContain(bendNodeId);
	});

	it('uses a stable monotonic node-label budget and explicit force policy', () => {
		const graph = createRuntimeGraph();
		graph.setNodeAttribute('B.md', 'hidden', false);
		graph.setEdgeAttribute('B-related-A', 'label', 'Related');

		const none = resolveG6LabelVisibility(graph, {
			labelDensity: 0,
			forceLabels: false,
		});
		const half = resolveG6LabelVisibility(graph, {
			labelDensity: 0.5,
			forceLabels: false,
		});
		const all = resolveG6LabelVisibility(graph, {
			labelDensity: 1,
			forceLabels: false,
		});
		const forced = resolveG6LabelVisibility(graph, {
			labelDensity: 0,
			forceLabels: true,
			nodeCapacity: 0,
		});
		const capped = resolveG6LabelVisibility(graph, {
			labelDensity: 1,
			forceLabels: false,
			nodeCapacity: 1,
		});

		expect(none.nodeIds.size).toBe(0);
		expect(half.nodeIds.size).toBe(1);
		expect(all.nodeIds.size).toBe(2);
		expect(forced.nodeIds.size).toBe(2);
		expect(capped.nodeIds.size).toBe(1);
		expect(all.edgeIds).toEqual(new Set(['A-to-B']));
		expect(forced.edgeIds).toEqual(new Set(['A-to-B', 'B-related-A']));
	});

	it('maps every supported shape and line pattern', () => {
		expect(
			(
				[
					'circle',
					'square',
					'diamond',
					'triangle',
					'hexagon',
					'star',
				] as const
			).map(resolveG6NodeType),
		).toEqual(['circle', 'rect', 'diamond', 'triangle', 'hexagon', 'star']);
		expect(resolveG6LineDash('solid')).toBeUndefined();
		expect(resolveG6LineDash('dotted')).toEqual([2, 4]);
	});

	it('keeps node emphasis in screen pixels and edge emphasis proportional', () => {
		const styles = createG6InteractionStyles(TEST_PALETTE, {
			geometry: 1,
			label: 0.5,
			screen: 0.25,
		});
		const selectedNode = evaluateStateStyle(
			styles.node.state?.[G6_INTERACTION_STATE.selected],
			{ style: { size: 20, fill: '#112233' } },
		);
		const hoveredEdge = evaluateStateStyle(
			styles.edge.state?.[G6_INTERACTION_STATE.hovered],
			{ style: { lineWidth: 3, stroke: '#445566' } },
		);
		const dimmedNode = evaluateStateStyle(
			styles.node.state?.[G6_INTERACTION_STATE.dimmed],
			{ style: { size: 12 } },
		);
		const dimmedEdge = styles.edge.state?.[
			G6_INTERACTION_STATE.dimmed
		] as Record<string, unknown>;
		const focusHiddenEdge = styles.edge.state?.[
			G6_INTERACTION_STATE.focusHidden
		] as Record<string, unknown>;

		expect(selectedNode).toMatchObject({
			size: 21.5,
			halo: true,
			haloLineWidth: 1,
		});
		expect(selectedNode).not.toHaveProperty('labelFontSize');
		expect(hoveredEdge).toMatchObject({
			lineWidth: 6,
			halo: false,
		});
		expect(dimmedNode).toMatchObject({
			fill: TEST_PALETTE.mutedNode,
			label: false,
		});
		expect(dimmedNode).not.toHaveProperty('opacity');
		expect(dimmedEdge).not.toHaveProperty('lineWidth');
		expect(dimmedEdge).toMatchObject({
			stroke: TEST_PALETTE.mutedEdge,
			endArrowFill: TEST_PALETTE.mutedEdge,
			endArrowStroke: TEST_PALETTE.mutedEdge,
			endArrowFillOpacity: 0.12,
			endArrowStrokeOpacity: 0.12,
		});
		expect(focusHiddenEdge).toMatchObject({
			opacity: 0,
			endArrowFillOpacity: 0,
			endArrowStrokeOpacity: 0,
			label: false,
		});
		expect(styles.node.state).not.toHaveProperty('selected');
		expect(styles.edge.state).not.toHaveProperty('selected');
	});
});

const TEST_PALETTE: GraphPalette = {
	node: '#111111',
	selected: '#222222',
	edge: '#333333',
	mutedNode: '#555555',
	mutedEdge: '#666666',
	label: '#777777',
	labelBackground: '#ffffff',
	background: '#ffffff',
};

function evaluateStateStyle(
	style: unknown,
	datum: { style: Record<string, string | number> },
): Record<string, unknown> {
	if (typeof style !== 'function') throw new Error('Expected state callback');
	return (style as (value: typeof datum) => Record<string, unknown>)(datum);
}

function createRuntimeGraph(): RuntimeGraph {
	const graph = new Graph<
		RuntimeNodeAttributes,
		RuntimeEdgeAttributes,
		Record<string, never>
	>({ multi: true, type: 'mixed' });
	graph.addNode('A.md', {
		label: 'A',
		x: 10,
		y: 20,
		size: 8,
		opacity: 0.5,
		color: '#112233',
		path: 'A.md',
		folder: '',
		domains: ['engineering'],
		tags: ['graph'],
		isPrimary: true,
		fixed: true,
		type: 'square',
	});
	graph.addNode('B.md', {
		label: 'B',
		x: 30,
		y: 40,
		size: 6,
		color: '#223344',
		path: 'B.md',
		folder: '',
		domains: [],
		tags: [],
		hidden: true,
	});
	graph.addDirectedEdgeWithKey('A-to-B', 'A.md', 'B.md', {
		relation: 'leads-to',
		type: 'dashed-chevron-arrow',
		size: 3,
		opacity: 0.75,
		color: '#445566',
		hidden: false,
		label: 'Leads to',
		forceLabel: true,
		lineStyle: 'dashed',
		arrowStyle: 'chevron',
		arrowSize: 1.5,
		logicalEdgeId: 'logical-A-B',
		logicalSource: 'A.md',
		logicalTarget: 'B.md',
		parallelGroupKey: 'A\0B',
		parallelLane: -0.5,
		parallelCount: 2,
		parallelDirection: 1,
	});
	graph.addUndirectedEdgeWithKey('B-related-A', 'B.md', 'A.md', {
		relation: 'related',
		type: 'dotted',
		size: 1,
		color: '#667788',
		hidden: false,
		label: '',
		forceLabel: false,
		lineStyle: 'dotted',
	});
	return graph;
}
