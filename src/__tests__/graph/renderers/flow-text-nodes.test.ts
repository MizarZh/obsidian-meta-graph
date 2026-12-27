import { flowTextLayoutReferenceExtent } from '@/graph/renderers/flow-title-viewport';
import {
	calculateSigmaCompatibleFitZoom,
	getPlanarGraphExtent,
} from '@/graph/renderers/planar-viewport-scale';
import { createFlowTextBoxFootprints } from '@/layouts/flow-node-footprints';
import { describe, expect, it, vi } from 'vitest';
import {
	createFlowTextBox,
	clipFlowTextBoxRoute,
	isInsideFlowTextBox,
} from '@/graph/flow-text-box';
import {
	GraphologyAdapter,
	type GraphPosition,
} from '@/graph/model/graphology-adapter';
import {
	toG6Data,
	resolveG6LabelVisibility,
} from '@/graph/renderers/g6/g6-data';
import {
	createG6InteractionStyles,
	G6_INTERACTION_STATE,
} from '@/graph/renderers/g6/g6-styles';
import { SigmaParallelEdgeLayer } from '@/graph/renderers/sigma/sigma-parallel-edge-layer';
import { isCanvasParallelEdge } from '@/graph/renderers/sigma/sigma-parallel-edge-policy';
import {
	applyStableLayout,
	createLayoutSnapshot,
} from '@/layouts/stable-layout';
import { DEFAULT_GRAPH_FORCE_SETTINGS } from '@/layouts/force-layout';
import type { GraphProjection } from '@/core/types';

const options = {
	labelSize: 14,
	labelBold: false,
	labelItalic: false,
	labelMaxWidth: 100,
};
const palette = {
	node: '#123456',
	selected: '#abcdef',
	edge: '#123456',
	mutedNode: '#888888',
	mutedEdge: '#777777',
	label: '#ffffff',
	labelBackground: '#222222',
	background: '#222222',
};
const projection: GraphProjection = {
	nodes: ['a', 'b'].map((id) => ({
		id,
		path: id,
		title: `${id} very long note title`,
		folder: '',
		tags: [],
		domains: [],
	})),
	edges: [
		{
			id: 'edge',
			source: 'a',
			target: 'b',
			directed: true,
			relation: 'leads-to',
			sourcePath: 'a',
			sourceField: 'leads-to',
		},
	],
	rootIds: new Set(['a']),
};
function fixture() {
	const graph = new GraphologyAdapter(palette).fromProjection(projection);
	graph.forEachNode((_id, node) => {
		node.flowTextBox = createFlowTextBox(
			node.label,
			options,
			(text) => Array.from(text).length * 7,
		);
	});
	graph.forEachEdge((_id, edge) => {
		edge.flowTextBoxEdge = true;
	});
	return graph;
}

describe('experimental Flow text nodes', () => {
	it('indexes only visible segments and rejects empty interiors of routed paths', () => {
		const hitGrid = new Map<string, unknown>();
		const layer = Object.assign(
			Object.create(SigmaParallelEdgeLayer.prototype),
			{
				hitGrid,
				sigma: { getDimensions: () => ({ width: 256, height: 256 }) },
				indexedRoutes: [
					{
						visual: { edgeId: 'edge' },
						route: {
							bounds: {
								left: -100000,
								top: 20,
								right: 200,
								bottom: 100000,
							},
							points: [
								{ x: -100000, y: 20 },
								{ x: 200, y: 20 },
								{ x: 200, y: 100000 },
							],
						},
						metrics: { hitWidth: 8 },
					},
				],
			},
		) as SigmaParallelEdgeLayer;
		expect(
			layer.getEdgeAtViewportPosition({ x: 200, y: 1200 }),
		).toBeUndefined();
		expect(
			layer.getEdgeAtViewportPosition({ x: -200, y: 20 }),
		).toBeUndefined();
		expect(hitGrid.size).toBe(0);
		expect(layer.getEdgeAtViewportPosition({ x: 100, y: 22 })).toBe('edge');
		expect(layer.getEdgeAtViewportPosition({ x: 198, y: 150 })).toBe(
			'edge',
		);
		expect(
			layer.getEdgeAtViewportPosition({ x: 100, y: 150 }),
		).toBeUndefined();
		expect(hitGrid.size).toBe(3);
		expect(hitGrid.get('1:2')).toEqual([]);
	});

	it('uses resolved text scale for G6 frames independently of ordinary node scaling', () => {
		const graph = fixture();
		const box = graph.getNodeAttribute('a', 'flowTextBox')!;
		const data = toG6Data(graph, {
			geometry: 9,
			label: 7,
			screen: 1,
			textBox: 0.5,
		});
		expect(data.nodes[0]!.style.size).toEqual([
			box.width * 0.5,
			box.height * 0.5,
		]);
		expect(data.nodes[0]!.style.labelFontSize).toBe(box.fontSize * 0.5);
	});
	it('reuses frame routes until geometry changes and excludes hidden endpoints', () => {
		const graph = fixture();
		graph.mergeNodeAttributes('a', { x: 0, y: 0 });
		graph.mergeNodeAttributes('b', { x: 300, y: 0 });
		const layer = layerForGraph(graph);
		const visual = {
			kind: 'canvas',
			edgeId: 'edge',
			runtimeEdgeIds: ['edge'],
			source: 'a',
			target: 'b',
			attributes: graph.getEdgeAttributes('edge'),
			directed: true,
		};
		layer.syncGeometryFrame(graph);
		const first = layer.getRoute(visual, { laneStep: 10 });
		expect(first).toBeDefined();
		const projection = vi.spyOn(layer.sigma, 'graphToViewport');
		layer.syncGeometryFrame(graph);
		expect(layer.getRoute(visual, { laneStep: 10 })).toBe(first);
		expect(projection).toHaveBeenCalledTimes(1);
		graph.setNodeAttribute('b', 'x', 500);
		layer.syncGeometryFrame(graph);
		expect(layer.getRoute(visual, { laneStep: 10 })).not.toBe(first);
		graph.setNodeAttribute('b', 'hidden', true);
		expect(layer.getRoute(visual, { laneStep: 10 })).toBeUndefined();
	});

	it('can draw at nominal size during synchronous Sigma construction', async () => {
		const context = Object.assign(class {}, {
			BOOL: 35670,
			BYTE: 5120,
			UNSIGNED_BYTE: 5121,
			SHORT: 5122,
			UNSIGNED_SHORT: 5123,
			INT: 5124,
			UNSIGNED_INT: 5125,
			FLOAT: 5126,
			TRIANGLES: 4,
		});
		vi.stubGlobal('WebGLRenderingContext', context);
		vi.stubGlobal('WebGL2RenderingContext', context);
		const { SigmaRenderer } =
			await import('@/graph/renderers/sigma/sigma-renderer');
		const renderer = Object.create(SigmaRenderer.prototype) as {
			scaleTextBoxSize(size: number): number;
			textBoxDisplaySize(size: number): number;
			scaleLabelsWithZoom: boolean;
			instance?: {
				getGraphToViewportRatio(): number;
				getCamera(): { getState(): { ratio: number } };
				scaleSize(size: number): number;
			};
		};
		expect(renderer.scaleTextBoxSize(14)).toBe(14);
		renderer.instance = {
			getGraphToViewportRatio: () => 2,
			getCamera: () => ({ getState: () => ({ ratio: 0.25 }) }),
			scaleSize: (size) => size * 50,
		};
		expect(renderer.scaleTextBoxSize(14)).toBe(14);
		renderer.scaleLabelsWithZoom = true;
		expect(renderer.scaleTextBoxSize(14)).toBe(28);
		expect(
			renderer.textBoxDisplaySize(100) * renderer.instance.scaleSize(1),
		).toBe(200);
		vi.unstubAllGlobals();
	});
	it('keeps a straight Flow self-link visible outside its frame', () => {
		const graph = fixture();
		const attributes = { ...graph.getEdgeAttributes('edge') };
		graph.dropNode('b');
		graph.addDirectedEdgeWithKey('loop', 'a', 'a', attributes);
		const node = graph.getNodeAttributes('a');
		const cached = layerForGraph(graph).getRoute(
			{
				kind: 'canvas',
				edgeId: 'loop',
				runtimeEdgeIds: ['loop'],
				source: 'a',
				target: 'a',
				attributes,
				directed: true,
			},
			{ laneStep: 10 },
		);
		expect(cached.route.points.length).toBeGreaterThan(2);
		expect(cached.route.points[0]!.y).toBeCloseTo(
			node.y - node.flowTextBox!.height / 2,
		);
		expect(cached.route.arrowTip.x).toBeCloseTo(
			node.x + node.flowTextBox!.width / 2,
		);
	});

	it('fits names without changing originals and retains an ellipsis at tiny widths', () => {
		const label = '中文😀 very long title';
		const box = createFlowTextBox(
			label,
			options,
			(text) => Array.from(text).length * 10,
		);
		expect(box.width).toBeLessThanOrEqual(120);
		expect(box.text).toContain('...');
		expect(box.height).toBeGreaterThan(box.fontSize);
		expect(
			createFlowTextBox(
				label,
				{ ...options, labelMaxWidth: 1 },
				(text) => text.length * 10,
			).text,
		).toBe('…');
	});
	it('picks rectangular corners without accepting the surrounding circle', () => {
		const box = { width: 100, height: 30 },
			center = { x: 0, y: 0 };
		expect(isInsideFlowTextBox({ x: 49, y: 14 }, center, box)).toBe(true);
		expect(isInsideFlowTextBox({ x: 0, y: 30 }, center, box)).toBe(false);
		expect(isInsideFlowTextBox({ x: 99, y: 29 }, center, box, 2)).toBe(
			true,
		);
	});
	it('clips interior bends and diagonal approaches against rectangles', () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 10, y: 0 },
			{ x: 100, y: 0 },
			{ x: 100, y: 100 },
		];
		const before = JSON.stringify(points);
		const clipped = clipFlowTextBoxRoute(
			points,
			points[0]!,
			points[3]!,
			{ width: 80, height: 30 },
			{ width: 60, height: 40 },
		);
		expect(clipped).toEqual([
			{ x: 40, y: 0 },
			{ x: 100, y: 0 },
			{ x: 100, y: 80 },
		]);
		expect(JSON.stringify(points)).toBe(before);
		expect(
			clipFlowTextBoxRoute(
				[
					{ x: 0, y: 0 },
					{ x: 100, y: 100 },
				],
				{ x: 0, y: 0 },
				{ x: 100, y: 100 },
				{ width: 80, height: 30 },
				{ width: 60, height: 40 },
			),
		).toEqual([
			{ x: 15, y: 15 },
			{ x: 80, y: 80 },
		]);
	});
	it('keeps G6 rectangular dimensions and centered names at zero label density', () => {
		const graph = fixture();
		const visibility = resolveG6LabelVisibility(graph, {
			labelDensity: 0,
			forceLabels: false,
		});
		const data = toG6Data(
			graph,
			{ geometry: 2, label: 1, screen: 1 },
			visibility,
		);
		const box = graph.getNodeAttribute('a', 'flowTextBox')!;
		expect(data.nodes[0]).toMatchObject({
			id: 'a',
			type: 'rect',
			states: [],
			style: {
				size: [box.width * 2, box.height * 2],
				label: true,
				labelPlacement: 'center',
				labelOffsetX: 0,
				labelFontSize: 28,
				labelBackground: false,
			},
		});
		const selected =
			createG6InteractionStyles(palette).node.state?.[
				G6_INTERACTION_STATE.selected
			];
		if (typeof selected !== 'function')
			throw new Error('Missing selection style');
		expect(selected.call({} as never, data.nodes[0]!)).toMatchObject({
			stroke: palette.selected,
			label: true,
		});
		expect(selected.call({} as never, data.nodes[0]!)).not.toHaveProperty(
			'size',
		);
	});
	it.each(
		(
			['straight', 'orthogonal', 'curve', 'spline', 'bundled'] as const
		).flatMap((flowEdgeStyle) =>
			(['elk', 'elk-interactive'] as const).map((flowLayout) => ({
				flowEdgeStyle,
				flowLayout,
			})),
		),
	)(
		'clips Sigma $flowEdgeStyle paths in $flowLayout and reserves screen frame clearance',
		async ({ flowEdgeStyle, flowLayout }) => {
			const graph = fixture();
			const snapshot = createLayoutSnapshot();
			await applyStableLayout(graph, snapshot, [], {
				mode: 'flow',
				flowLayout,
				flowNodeFootprints: createFlowTextBoxFootprints(graph),
				forceLayout: true,
				graphSpacing: 1,
				graphForceSettings: DEFAULT_GRAPH_FORCE_SETTINGS,
				flowEdgeStyle,
				flowDirection: 'LR',
				flowLayerSpacing: 1,
				flowLaneSpacing: 1,
				flowCornerRadius: 12,
				arcSpacing: 1,
				arcDirection: 'right',
				arcLabelAngle: 'auto',
				nodeSort: 'name',
				nodeSortDirection: 'asc',
			});
			for (const viewport of [
				{ width: 800, height: 600 },
				{ width: 320, height: 900 },
			]) {
				const extent = flowTextLayoutReferenceExtent(
					getPlanarGraphExtent(graph),
					viewport,
				);
				const scale = calculateSigmaCompatibleFitZoom(extent, viewport);
				const a = graph.getNodeAttributes('a'),
					b = graph.getNodeAttributes('b');
				expect(scale).toBeCloseTo(1);
				expect(Math.abs(a.x - b.x) * scale).toBeGreaterThan(
					(a.flowTextBox!.width + b.flowTextBox!.width) / 2,
				);
			}
			const ids = graph.edges(),
				attributes = graph.getEdgeAttributes(ids[0]!);
			expect(
				ids.every((id) =>
					isCanvasParallelEdge(
						graph.getEdgeAttributes(id),
						graph.extremities(id),
					),
				),
			).toBe(true);
			const layer = layerForGraph(graph);
			const original = JSON.stringify(graph.export());
			const cached = layer.getRoute(
				{
					kind: 'canvas',
					edgeId: 'edge',
					runtimeEdgeIds: ids,
					source: 'a',
					target: 'b',
					attributes,
					directed: true,
				},
				{ laneStep: 10 },
			);
			expect(cached).toBeDefined();
			for (const [id, point] of [
				['a', cached.route.points[0]!],
				['b', cached.route.points.at(-1)!],
			] as const) {
				const node = graph.getNodeAttributes(id),
					box = node.flowTextBox!;
				const boundary = Math.max(
					Math.abs(point.x - node.x) / (box.width / 2),
					Math.abs(point.y - node.y) / (box.height / 2),
				);
				expect(boundary).toBeCloseTo(1);
			}
			expect(cached.route.arrowTip).toEqual(cached.route.points.at(-1));
			expect(JSON.stringify(graph.export())).toBe(original);
			const g6 = toG6Data(
				graph,
				undefined,
				undefined,
				undefined,
				undefined,
				snapshot.edgeRoutes,
			);
			expect(g6.nodes.map((node) => node.id)).toEqual(['a', 'b']);
			expect(g6.edges.map((edge) => edge.id)).toEqual(['edge']);
		},
	);
});

function layerForGraph(graph: ReturnType<typeof fixture>) {
	return Object.assign(Object.create(SigmaParallelEdgeLayer.prototype), {
		routeCache: new Map(),
		getRenderedLabelSize: (size: number) => size,
		geometryNodes: new Map(),
		geometryRevision: 0,
		flowRouteIndex: new Map(),
		getGraph: () => graph,
		getState: () => ({}),
		sigma: {
			graphToViewport: (p: GraphPosition) => ({
				x: p.x,
				y: p.y,
			}),
			scaleSize: (size: number) => size,
			getGraphToViewportRatio: () => 1,
			getCamera: () => ({ getState: () => ({ ratio: 1, angle: 0 }) }),
			getDimensions: () => ({ width: 800, height: 600 }),
		},
	}) as {
		syncGeometryFrame(graph: ReturnType<typeof fixture>): void;
		sigma: { graphToViewport(p: GraphPosition): GraphPosition };
		getRoute(
			visual: unknown,
			metrics: unknown,
		): {
			route: { points: GraphPosition[]; arrowTip: GraphPosition };
		};
	};
}
