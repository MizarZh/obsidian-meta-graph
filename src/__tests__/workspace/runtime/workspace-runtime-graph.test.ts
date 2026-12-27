import { toG6Data, createG6StylePatch } from '@/graph/renderers/g6/g6-data';
import { isCanvasParallelEdge } from '@/graph/renderers/sigma/sigma-parallel-edge-policy';
import { getActiveChartStyle } from '@/workspace/state/chart-selectors';
import { withChartStyle } from '@/__tests__/fixtures/chart-style';
import { describe, expect, it, vi } from 'vitest';
import type { GraphProjection, KnowledgeEdge } from '@/core/types';
import type { GraphPalette } from '@/graph/styles/graph-styles';
import {
	applyBundledFlowEdges,
	createBundledFlowRoutes,
} from '@/layouts/elk-flow-layout';
import {
	createWorkspaceRuntimeGraph,
	prepareWorkspaceRuntimeGraphVisibilityIndex,
	syncWorkspaceRuntimeGraphStyles,
	syncWorkspaceRuntimeGraphVisibility,
} from '@/ui/workspace/runtime-graph';
import { createWorkspaceState } from '@/workspace/state/workspace-state';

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
	],
	edges: [],
	rootIds: new Set(['A.md']),
};

describe('parallel lanes during live style edits', () => {
	it('hides and restores one relation without moving nodes or rebuilding the graph', () => {
		const state = createWorkspaceState(200);
		const data: GraphProjection = {
			nodes: ['A', 'B'].map((id) => ({
				id,
				path: id,
				title: id,
				folder: '',
				tags: [],
				domains: [],
			})),
			edges: ['one', 'two'].map((id) => ({
				id,
				source: 'A',
				target: 'B',
				relation: id,
				directed: true,
				sourcePath: 'A',
				sourceField: id,
			})),
			rootIds: new Set(['A']),
		};
		const hidden = withChartStyle(state, {
			linkRules: [
				{
					id: 'hide',
					field: 'relation',
					value: 'two',
					color: '#000000',
					size: 1,
					lineStyle: 'solid',
					label: '',
					showLabel: false,
					hidden: true,
				},
			],
		});
		const graph = createWorkspaceRuntimeGraph(
			data,
			new Map(),
			state,
			palette,
		);
		const before = graph.mapNodes((id, node) => [id, node.x, node.y]);
		expect(toG6Data(graph).edges.every((e) => e.type === 'quadratic')).toBe(
			true,
		);
		syncWorkspaceRuntimeGraphStyles(graph, data, hidden, palette);
		expect(graph.getEdgeAttributes('one')).toMatchObject({
			parallelCount: 1,
			parallelLane: 0,
			hidden: false,
		});
		expect(graph.getEdgeAttribute('two', 'hidden')).toBe(true);
		expect(
			isCanvasParallelEdge(graph.getEdgeAttributes('one'), ['A', 'B']),
		).toBe(false);
		const patch = createG6StylePatch(graph, {
			nodeIds: [],
			edgeIds: ['one', 'two'],
		});
		expect(patch.edges.find((e) => e.id === 'one')).toMatchObject({
			type: 'line',
			style: { curveOffset: 0 },
		});
		const fresh = createWorkspaceRuntimeGraph(
			data,
			new Map(),
			hidden,
			palette,
		);
		expect(fresh.getEdgeAttribute('one', 'parallelCount')).toBe(1);
		syncWorkspaceRuntimeGraphStyles(graph, data, state, palette);
		expect(graph.getEdgeAttribute('one', 'parallelCount')).toBe(2);
		expect(toG6Data(graph).edges.every((e) => e.type === 'quadratic')).toBe(
			true,
		);
		expect(graph.mapNodes((id, node) => [id, node.x, node.y])).toEqual(
			before,
		);
	});
});

describe('workspace runtime graph', () => {
	it('preserves traced styles and restores fading exactly', () => {
		const state = createWorkspaceState(200);
		const data = {
			...projection,
			nodes: [
				...projection.nodes,
				{ ...projection.nodes[0]!, id: 'B.md' },
			],
		};
		const graph = createWorkspaceRuntimeGraph(
			data,
			new Map(),
			state,
			palette,
		);
		const original = { ...graph.getNodeAttributes('B.md') };
		const tracedOriginal = { ...graph.getNodeAttributes('A.md') };
		expect(graph.getAttribute('traceActive')).toBe(false);
		state.trace = { mode: 'downstream', source: 'A.md' };
		syncWorkspaceRuntimeGraphStyles(graph, data, state, palette);
		expect(graph.getAttribute('traceActive')).toBe(true);
		expect(graph.getNodeAttributes('A.md')).toMatchObject(tracedOriginal);
		expect(graph.getNodeAttribute('B.md', 'opacity')).toBeCloseTo(
			(original.opacity ?? 1) * 0.18,
		);
		syncWorkspaceRuntimeGraphStyles(graph, data, state, palette);
		expect(graph.getNodeAttribute('B.md', 'opacity')).toBeCloseTo(
			(original.opacity ?? 1) * 0.18,
		);
		state.trace = undefined;
		syncWorkspaceRuntimeGraphStyles(graph, data, state, palette);
		expect(graph.getNodeAttributes('B.md')).toMatchObject(original);
		expect(graph.getAttribute('traceActive')).toBe(false);
		state.trace = { mode: 'path', source: 'A.md', target: 'B.md' };
		syncWorkspaceRuntimeGraphStyles(graph, data, state, palette);
		expect(graph.getAttribute('traceActive')).toBe(false);
	});
	it('preserves distinct relationship styles during trace creation and refresh', () => {
		const state = createWorkspaceState(200);
		getActiveChartStyle(state).plainLinkOverrides = {
			color: '#123456',
			size: 3,
			opacity: 0.4,
			lineStyle: 'dotted',
		};
		const data: GraphProjection = {
			...projection,
			nodes: [
				...projection.nodes,
				{ ...projection.nodes[0]!, id: 'B.md' },
				{ ...projection.nodes[0]!, id: 'C.md' },
			],
			edges: [
				{
					id: 'relation',
					source: 'A.md',
					target: 'B.md',
					kind: 'relation',
					relation: 'related',
					sourceField: 'related',
					sourcePath: 'A.md',
					directed: true,
				},
				{
					id: 'plain',
					source: 'B.md',
					target: 'C.md',
					kind: 'plain-link',
					relation: 'link',
					sourceField: 'body',
					sourcePath: 'B.md',
					directed: true,
				},
			],
		};
		const graph = createWorkspaceRuntimeGraph(
			data,
			new Map(),
			state,
			palette,
		);
		const original = data.edges.map((edge) => ({
			...graph.getEdgeAttributes(edge.id),
		}));
		expect(original[0]!.color).not.toBe(original[1]!.color);
		state.trace = { mode: 'downstream', source: 'A.md' };
		syncWorkspaceRuntimeGraphStyles(graph, data, state, palette);
		const rebuilt = createWorkspaceRuntimeGraph(
			data,
			new Map(),
			state,
			palette,
		);
		for (const result of [graph, rebuilt]) {
			data.edges.forEach((edge, index) => {
				expect(result.getEdgeAttributes(edge.id)).toMatchObject(
					original[index]!,
				);
			});
		}
	});
	it('matches link defaults while preserving independent style overrides', () => {
		const state = createWorkspaceState(200);
		const links: GraphProjection = {
			...projection,
			nodes: [
				...projection.nodes,
				{ ...projection.nodes[0]!, id: 'B.md' },
				{ ...projection.nodes[0]!, id: 'missing', kind: 'unresolved' },
			],
			edges: [
				{
					id: 'plain',
					source: 'A.md',
					target: 'B.md',
					kind: 'plain-link',
					relation: 'link',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'body',
				},
				{
					id: 'unresolved',
					source: 'A.md',
					target: 'missing',
					kind: 'unresolved-link',
					relation: 'link',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'body',
				},
			],
		};
		const graph = createWorkspaceRuntimeGraph(
			links,
			new Map(),
			state,
			palette,
		);
		for (const key of [
			'color',
			'size',
			'lineStyle',
			'opacity',
			'arrowStyle',
			'arrowSize',
		] as const) {
			expect(graph.getEdgeAttribute('unresolved', key)).toEqual(
				graph.getEdgeAttribute('plain', key),
			);
		}
		getActiveChartStyle(state).plainLinkOverrides = {
			color: '#123456',
			size: 3,
			opacity: 0.4,
			lineStyle: 'solid',
		};
		getActiveChartStyle(state).unresolvedLinkOverrides = {
			color: '#abcdef',
			size: 2,
			opacity: 0.7,
			lineStyle: 'dotted',
		};
		syncWorkspaceRuntimeGraphStyles(graph, links, state, palette);
		const rebuilt = createWorkspaceRuntimeGraph(
			links,
			new Map(),
			state,
			palette,
		);
		for (const result of [graph, rebuilt]) {
			expect(result.getEdgeAttributes('plain')).toMatchObject(
				getActiveChartStyle(state).plainLinkOverrides,
			);
			expect(result.getEdgeAttributes('unresolved')).toMatchObject(
				getActiveChartStyle(state).unresolvedLinkOverrides,
			);
		}
	});

	it('preserves context titles, opacity, and size through style-only updates', () => {
		const state = createWorkspaceState(200);
		const expanded: GraphProjection = {
			...projection,
			nodes: [
				...projection.nodes,
				{ ...projection.nodes[0]!, id: 'B.md', path: 'B.md' },
			],
			contextIds: new Set(['B.md']),
		};
		const graph = createWorkspaceRuntimeGraph(
			expanded,
			new Map(),
			state,
			palette,
		);
		expect(graph.getNodeAttribute('A.md', 'label')).toBe('A');
		expect(graph.getNodeAttribute('B.md', 'label')).toBe('A');
		expect(expanded.nodes[1]?.title).toBe('A');
		expect(graph.getNodeAttribute('B.md', 'opacity')).toBeCloseTo(
			graph.getNodeAttribute('A.md', 'opacity')!,
		);
		expect(graph.getNodeAttribute('B.md', 'size')).toBe(
			graph.getNodeAttribute('A.md', 'size'),
		);
		const next = withChartStyle(
			{ ...state },
			{ nodeOverrides: { opacity: 0.5 } },
		);
		syncWorkspaceRuntimeGraphStyles(graph, expanded, next, palette);
		const fresh = createWorkspaceRuntimeGraph(
			expanded,
			new Map(),
			next,
			palette,
		);
		expect(graph.getNodeAttribute('B.md', 'label')).toBe('A');
		expect(graph.getNodeAttribute('B.md', 'opacity')).toBeCloseTo(0.5);
		expect(graph.getNodeAttribute('B.md', 'opacity')).toBe(
			fresh.getNodeAttribute('B.md', 'opacity'),
		);
	});

	it.each([
		{ kind: 'relation', directed: true },
		{ kind: 'relation', directed: false },
		{ kind: 'plain-link', directed: true },
		{ kind: 'unresolved-link', directed: true },
		{ semantic: false, directed: true },
	] satisfies Partial<KnowledgeEdge>[])(
		'keeps freshly built and incrementally updated edge styles identical: %j',
		(edgeOptions) => {
			const state = createWorkspaceState(200);
			const styledProjection: GraphProjection = {
				...projection,
				nodes: [
					...projection.nodes,
					{
						...projection.nodes[0]!,
						id: 'B.md',
						path: 'B.md',
						title: 'B',
					},
				],
				edges: [
					{
						id: 'edge',
						source: 'A.md',
						target: 'B.md',
						relation: 'leads-to',
						sourcePath: 'A.md',
						sourceField: 'leads-to',
						...edgeOptions,
					},
				],
				hiddenNodeIds: new Set(['B.md']),
			};
			const graph = createWorkspaceRuntimeGraph(
				styledProjection,
				new Map(),
				state,
				palette,
			);
			const nextState = withChartStyle(
				{ ...state },
				{
					linkOverrides: {
						color: '#ff0000',
						size: 4,
						opacity: 0.3,
						arrowSize: 2,
						arrowStyle: 'chevron' as const,
						showLabel: true,
						label: '',
					},
					plainLinkOverrides: {
						color: '#00ff00',
						size: 5,
						opacity: 0.4,
						arrowSize: 3,
						lineStyle: 'dotted' as const,
						hidden: true,
					},
					unresolvedLinkOverrides: {
						color: '#0000ff',
						size: 6,
						opacity: 0.5,
						arrowSize: 4,
						lineStyle: 'dash-dot' as const,
					},
					linkRules: [
						{
							id: 'rule',
							field: 'all' as const,
							value: '',
							color: '#abcdef',
							size: 7,
							opacity: 0.6,
							arrowSize: 5,
							arrowStyle: 'chevron' as const,
							lineStyle: 'dashed' as const,
							label: 'Next',
							showLabel: true,
							hidden: false,
						},
					],
				},
			);
			const fresh = createWorkspaceRuntimeGraph(
				styledProjection,
				new Map(),
				nextState,
				palette,
			);
			syncWorkspaceRuntimeGraphStyles(
				graph,
				styledProjection,
				nextState,
				palette,
			);
			expect(graph.getEdgeAttributes('edge')).toEqual(
				fresh.getEdgeAttributes('edge'),
			);
			const kind =
				'kind' in edgeOptions ? edgeOptions.kind : 'plain-link';
			expect(graph.getEdgeAttributes('edge')).toMatchObject({
				color:
					kind === 'relation'
						? '#abcdef'
						: kind === 'plain-link'
							? '#00ff00'
							: '#0000ff',
				label: kind === 'relation' ? 'Next' : '',
				forceLabel: kind === 'relation',
				hidden: true,
			});
			// Default labels and blank-color palette fallback must agree too.
			getActiveChartStyle(nextState).linkRules = [];
			getActiveChartStyle(nextState).linkOverrides.color = '';
			const defaults = createWorkspaceRuntimeGraph(
				styledProjection,
				new Map(),
				nextState,
				palette,
			);
			syncWorkspaceRuntimeGraphStyles(
				graph,
				styledProjection,
				nextState,
				palette,
			);
			expect(graph.getEdgeAttributes('edge')).toEqual(
				defaults.getEdgeAttributes('edge'),
			);
		},
	);

	it('builds a runtime graph with active workspace styles and cached positions', () => {
		const graph = createWorkspaceRuntimeGraph(
			projection,
			new Map([['A.md', { x: 10, y: 20 }]]),
			createWorkspaceState(200),
			palette,
		);

		expect(graph.getNodeAttributes('A.md')).toMatchObject({
			color: '#7c6ff0',
			type: 'circle',
			x: 10,
			y: 20,
			fixed: true,
		});
	});

	it('syncs node shape rules without replacing the runtime graph', () => {
		const state = createWorkspaceState(200);
		const graph = createWorkspaceRuntimeGraph(
			projection,
			new Map(),
			state,
			palette,
		);
		const nextState = withChartStyle(
			{ ...state },
			{
				nodeRules: [
					{
						id: 'shape',
						field: 'all' as const,
						value: '',
						color: '#7c6ff0',
						size: 7,
						shape: 'diamond' as const,
					},
				],
			},
		);

		syncWorkspaceRuntimeGraphStyles(graph, projection, nextState, palette);

		expect(graph.getNodeAttribute('A.md', 'type')).toBe('diamond');
	});

	it('syncs active style changes onto an existing runtime graph', () => {
		const styledProjection: GraphProjection = {
			...projection,
			nodes: [
				...projection.nodes,
				{
					id: 'B.md',
					path: 'B.md',
					title: 'B',
					folder: '',
					domains: [],
					tags: [],
				},
			],
			edges: [
				{
					id: 'A->B',
					source: 'A.md',
					target: 'B.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
			],
		};
		const state = createWorkspaceState(200);
		const graph = createWorkspaceRuntimeGraph(
			styledProjection,
			new Map(),
			state,
			palette,
		);
		const nextState = withChartStyle(
			{ ...state },
			{
				nodeRules: [
					{
						id: 'node',
						field: 'file.basename',
						operator: 'is',
						value: 'A',
						color: '#ff0000',
						size: 11,
					},
				],
				linkRules: [
					{
						id: 'link',
						field: 'relation',
						value: 'leads-to',
						color: '#00ff00',
						size: 3,
						lineStyle: 'dashed',
						label: 'Next',
						showLabel: true,
						hidden: false,
					},
				],
			},
		) satisfies typeof state;

		syncWorkspaceRuntimeGraphStyles(
			graph,
			styledProjection,
			nextState,
			palette,
		);

		expect(graph.getNodeAttributes('A.md')).toMatchObject({
			color: '#ff0000',
			size: 11,
		});
		expect(graph.getEdgeAttributes('A->B')).toMatchObject({
			color: '#00ff00',
			size: 3,
			lineStyle: 'dashed',
			type: 'dashed-arrow',
			label: 'Next',
			forceLabel: true,
		});
	});

	it('keeps bundled labels on target branches during style sync', () => {
		const bundledProjection: GraphProjection = {
			...projection,
			nodes: [
				...projection.nodes,
				{
					id: 'B.md',
					path: 'B.md',
					title: 'B',
					folder: '',
					domains: [],
					tags: [],
				},
				{
					id: 'C.md',
					path: 'C.md',
					title: 'C',
					folder: '',
					domains: [],
					tags: [],
				},
			],
			edges: [
				{
					id: 'A->B',
					source: 'A.md',
					target: 'B.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
				{
					id: 'A->C',
					source: 'A.md',
					target: 'C.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
			],
		};
		const base = createWorkspaceState(200);
		const state = withChartStyle(base, {
			linkOverrides: {
				...getActiveChartStyle(base).linkOverrides,
				showLabel: false,
			},
		});
		const graph = createWorkspaceRuntimeGraph(
			bundledProjection,
			new Map([
				['A.md', { x: 0, y: 0 }],
				['B.md', { x: 200, y: -60 }],
				['C.md', { x: 200, y: 60 }],
			]),
			state,
			palette,
		);

		const routes = createBundledFlowRoutes(graph, new Map(), 'LR');
		const paths = applyBundledFlowEdges(graph, routes);
		for (const { id } of bundledProjection.edges) {
			expect(graph.getEdgeAttribute(id, 'label')).toBe('');
			expect(paths.get(id)?.label).toBeDefined();
		}
		syncWorkspaceRuntimeGraphStyles(
			graph,
			bundledProjection,
			withChartStyle(
				{ ...state },
				{
					linkRules: [
						{
							id: 'label',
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
				},
			),
			palette,
		);

		expect(graph.order).toBe(3);
		expect(graph.size).toBe(2);
		for (const { id, source, target } of bundledProjection.edges) {
			expect(graph.extremities(id)).toEqual([source, target]);
			expect(graph.getEdgeAttributes(id)).toMatchObject({
				label: 'Leads to',
				forceLabel: true,
			});
			const route = paths.get(id)!;
			const branch = routes.get(id)!;
			expect(route.labelSegment).toBe(3);
			expect(route.commands[2]!.to).toEqual(branch[2]);
			expect(route.commands[3]!.to).toEqual(branch[3]);
			expect(route.label?.position).toEqual({
				x: branch[3]!.x,
				y: (branch[2]!.y + branch[3]!.y) / 2,
			});
		}
	});

	it('syncs projection hidden nodes without replacing the runtime graph', () => {
		const styledProjection: GraphProjection = {
			...projection,
			nodes: [
				...projection.nodes,
				{
					id: 'B.md',
					path: 'B.md',
					title: 'B',
					folder: '',
					domains: [],
					tags: [],
				},
			],
			edges: [
				{
					id: 'A->B',
					source: 'A.md',
					target: 'B.md',
					relation: 'leads-to',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'leads-to',
				},
			],
		};
		const state = createWorkspaceState(200);
		const graph = createWorkspaceRuntimeGraph(
			styledProjection,
			new Map(),
			state,
			palette,
		);
		const nodeAttributesUpdated = vi.fn();
		const edgeAttributesUpdated = vi.fn();
		graph.on('nodeAttributesUpdated', nodeAttributesUpdated);
		graph.on('edgeAttributesUpdated', edgeAttributesUpdated);

		prepareWorkspaceRuntimeGraphVisibilityIndex(graph);
		const hiddenChanges = syncWorkspaceRuntimeGraphVisibility(
			graph,
			{
				...styledProjection,
				hiddenNodeIds: new Set(['B.md']),
			},
			['B.md'],
		);

		expect(graph.getNodeAttribute('B.md', 'hidden')).toBe(true);
		expect(graph.getEdgeAttribute('A->B', 'hidden')).toBe(true);
		expect(hiddenChanges).toEqual({
			nodeIds: ['B.md'],
			edgeIds: ['A->B'],
		});
		expect(nodeAttributesUpdated).not.toHaveBeenCalled();
		expect(edgeAttributesUpdated).not.toHaveBeenCalled();

		syncWorkspaceRuntimeGraphVisibility(graph, styledProjection, ['B.md']);

		expect(graph.getNodeAttribute('B.md', 'hidden')).toBe(false);
		expect(graph.getEdgeAttribute('A->B', 'hidden')).toBe(false);

		const styleHiddenGraph = createWorkspaceRuntimeGraph(
			styledProjection,
			new Map(),
			withChartStyle(
				{ ...state },
				{
					linkOverrides: {
						...getActiveChartStyle(state).linkOverrides,
						hidden: true,
					},
				},
			),
			palette,
		);
		syncWorkspaceRuntimeGraphVisibility(styleHiddenGraph, styledProjection);

		expect(styleHiddenGraph.getEdgeAttribute('A->B', 'hidden')).toBe(true);
	});

	it('renders plain links as muted compatibility edges', () => {
		const plainProjection: GraphProjection = {
			...projection,
			nodes: [
				...projection.nodes,
				{
					id: 'B.md',
					path: 'B.md',
					title: 'B',
					folder: '',
					domains: [],
					tags: [],
				},
			],
			edges: [
				{
					id: 'A-plain-B',
					kind: 'plain-link',
					semantic: false,
					source: 'A.md',
					target: 'B.md',
					relation: 'link',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'body',
				},
			],
		};
		const graph = createWorkspaceRuntimeGraph(
			plainProjection,
			new Map(),
			withChartStyle(
				{ ...createWorkspaceState(200) },
				{
					plainLinkOverrides: {
						color: '#123456',
						size: 4,
						lineStyle: 'dotted',
					},
				},
			),
			palette,
		);

		expect(graph.getEdgeAttributes('A-plain-B')).toMatchObject({
			color: '#123456',
			size: 4,
			lineStyle: 'dotted',
			type: 'dotted-arrow',
			label: '',
			forceLabel: false,
			kind: 'plain-link',
			semantic: false,
		});
	});

	it('renders unresolved links as styled compatibility edges', () => {
		const unresolvedProjection: GraphProjection = {
			...projection,
			nodes: [
				...projection.nodes,
				{
					id: '__unresolved__/Missing',
					kind: 'unresolved',
					path: 'Missing',
					title: 'Missing',
					folder: '',
					domains: [],
					tags: [],
				},
			],
			edges: [
				{
					id: 'A-unresolved-Missing',
					kind: 'unresolved-link',
					semantic: false,
					source: 'A.md',
					target: '__unresolved__/Missing',
					relation: 'link',
					directed: true,
					sourcePath: 'A.md',
					sourceField: 'body',
				},
			],
		};
		const graph = createWorkspaceRuntimeGraph(
			unresolvedProjection,
			new Map(),
			withChartStyle(
				{ ...createWorkspaceState(200) },
				{
					unresolvedNodeOverrides: {
						color: '#abcdef',
						size: 5,
					},
					unresolvedLinkOverrides: {
						color: '#d97706',
						size: 2,
						lineStyle: 'dotted',
					},
				},
			),
			palette,
		);

		expect(graph.getNodeAttributes('__unresolved__/Missing')).toMatchObject(
			{
				kind: 'unresolved',
				color: '#abcdef',
				size: 5,
			},
		);
		expect(graph.getEdgeAttributes('A-unresolved-Missing')).toMatchObject({
			color: '#d97706',
			size: 2,
			lineStyle: 'dotted',
			type: 'dotted-arrow',
			label: '',
			forceLabel: false,
			kind: 'unresolved-link',
			semantic: false,
		});
	});
});
