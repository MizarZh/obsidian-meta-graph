import { describe, expect, it, vi } from 'vitest';
import type { GraphProjection } from '@/core/types';
import {
	GraphologyAdapter,
	type GraphPosition,
} from '@/graph/model/graphology-adapter';
import type { GraphPalette } from '@/graph/styles/graph-styles';
import { ElkFlowLayout } from '@/layouts/elk-flow-layout';
import { MultilevelStressLayout } from '@/layouts/multilevel-stress-layout';
import {
	DEFAULT_GRAPH_FORCE_SETTINGS,
	ForceAtlasLayout,
} from '@/layouts/force-layout';
import {
	applyStableLayout,
	createLayoutSnapshot,
	getLayoutSnapshotKey,
	hydrateManualLayoutPositions,
	LayoutSnapshotStore,
} from '@/layouts/stable-layout';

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
	nodes: [node('A.md', 'A'), node('B.md', 'B')],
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
	rootIds: new Set(['A.md']),
};

const bundledProjection: GraphProjection = {
	...projection,
	nodes: [...projection.nodes, node('C.md', 'C')],
	edges: [
		projection.edges[0]!,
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

describe('stable layout orchestration', () => {
	const returning = {
		chartSwitch: true,
		forceLayout: true,
		graphSpacing: 1,
		graphForceSettings: DEFAULT_GRAPH_FORCE_SETTINGS,
		flowEdgeStyle: 'orthogonal',
		flowDirection: 'LR',
		flowLayerSpacing: 1,
		flowLaneSpacing: 1,
		arcSpacing: 1,
		arcDirection: 'right',
		arcLabelAngle: 'auto',
		nodeSort: 'name',
		nodeSortDirection: 'asc',
	} as const;

	it('preserves dragged Network positions only on an identical chart return', async () => {
		const snapshot = createLayoutSnapshot();
		const solver = vi.spyOn(ForceAtlasLayout.prototype, 'apply');
		const options = { ...returning, mode: 'graph' } as const;
		const graph = () =>
			new GraphologyAdapter(palette).fromProjection(
				projection,
				snapshot.positions,
			);
		await applyStableLayout(graph(), snapshot, [], {
			...options,
			chartSwitch: false,
		});
		snapshot.positions.set('A.md', { x: 900, y: -200 });
		expect(await applyStableLayout(graph(), snapshot, [], options)).toBe(
			'restored',
		);
		expect(snapshot.positions.get('A.md')).toEqual({ x: 900, y: -200 });
		expect(
			await applyStableLayout(graph(), snapshot, [], {
				...options,
				graphForceSettings: {
					...options.graphForceSettings,
					dragLinkForce: 1.5,
					returnForce: 1.5,
				},
			}),
		).toBe('restored');
		expect(solver).toHaveBeenCalledTimes(1);
		await applyStableLayout(graph(), snapshot, [], {
			...options,
			chartSwitch: false,
		});
		await applyStableLayout(graph(), snapshot, [], {
			...options,
			graphSpacing: 2,
		});
		const changed = graph();
		changed.dropEdge('A-to-B');
		await applyStableLayout(changed, snapshot, [], {
			...options,
			graphSpacing: 2,
		});
		expect(solver).toHaveBeenCalledTimes(4);
		solver.mockRestore();
	});

	it('does not reuse a cancelled Network solve on the next switch', async () => {
		const snapshot = createLayoutSnapshot();
		const options = { ...returning, mode: 'graph' } as const;
		const graph = () =>
			new GraphologyAdapter(palette).fromProjection(
				projection,
				snapshot.positions,
			);
		await applyStableLayout(graph(), snapshot, [], options);
		const positions = new Map(snapshot.positions);
		let stale = false;
		const solver = vi
			.spyOn(ForceAtlasLayout.prototype, 'apply')
			.mockImplementationOnce(async () => {
				stale = true;
			});
		await applyStableLayout(graph(), snapshot, [], {
			...options,
			chartSwitch: false,
			isStale: () => stale,
		});
		expect(snapshot.positions).toEqual(positions);
		await applyStableLayout(graph(), snapshot, [], options);
		expect(solver).toHaveBeenCalledTimes(2);
		solver.mockRestore();
	});

	it('keeps fast, default and interactive ELK results separate on the same chart', async () => {
		const snapshot = createLayoutSnapshot();
		const graph = () =>
			new GraphologyAdapter(palette).fromProjection(
				projection,
				snapshot.positions,
			);
		const solve = (flowLayout: 'elk' | 'elk-fast' | 'elk-interactive') =>
			applyStableLayout(graph(), snapshot, [], {
				...returning,
				mode: 'flow',
				flowLayout,
			});
		expect(await solve('elk')).toBeUndefined();
		expect(await solve('elk-fast')).toBeUndefined();
		expect(await solve('elk-fast')).toBe('restored');
		expect(await solve('elk')).toBeUndefined();
		expect(await solve('elk-interactive')).toBeUndefined();
		expect(await solve('elk')).toBeUndefined();
	});

	it('replays Flow routes only for unchanged topology, relation data and membership', async () => {
		const snapshot = createLayoutSnapshot();
		const solver = vi.spyOn(ElkFlowLayout.prototype, 'apply');
		const options = { ...returning, mode: 'flow' } as const;
		const graph = () =>
			new GraphologyAdapter(palette).fromProjection(
				projection,
				snapshot.positions,
			);
		await applyStableLayout(graph(), snapshot, [], options);
		const routes = snapshot.edgeRoutes;
		expect(routes?.size).toBeGreaterThan(0);
		expect(await applyStableLayout(graph(), snapshot, [], options)).toBe(
			'restored',
		);
		expect(snapshot.edgeRoutes).toEqual(routes);
		expect(solver).toHaveBeenCalledTimes(1);
		const grouped = { ...options, groupByNode: new Map([['A.md', 'g']]) };
		await applyStableLayout(graph(), snapshot, [], grouped);
		const changed = graph();
		changed.setEdgeAttribute('A-to-B', 'sourceField', 'next');
		await applyStableLayout(changed, snapshot, [], grouped);
		expect(solver).toHaveBeenCalledTimes(3);
		solver.mockRestore();
	});

	it('restores the Stable ForceAtlas2 baseline despite dragged snapshot positions', async () => {
		const graph = new GraphologyAdapter(palette).fromProjection(
			bundledProjection,
			new Map(),
		);
		const snapshot = createLayoutSnapshot();
		const solver = vi.spyOn(ForceAtlasLayout.prototype, 'apply');
		const solve = (forceLayout: boolean, graphSpacing = 1) =>
			applyStableLayout(graph, snapshot, [], {
				mode: 'graph',
				stableLayout: true,
				forceLayout,
				graphSpacing,
				graphForceSettings: DEFAULT_GRAPH_FORCE_SETTINGS,
				flowEdgeStyle: 'straight',
				flowDirection: 'LR',
				flowLayerSpacing: 1,
				flowLaneSpacing: 1,
				arcSpacing: 1,
				arcDirection: 'right',
				arcLabelAngle: 'auto',
				nodeSort: 'name',
				nodeSortDirection: 'asc',
			});
		await solve(false);
		const baseline = new Map(snapshot.positions);
		for (const forceLayout of [true, false]) {
			graph.forEachNode((id) => {
				graph.mergeNodeAttributes(id, { x: 900, y: -200 });
				snapshot.positions.set(id, { x: 900, y: -200 });
			});
			solver.mockClear();
			await solve(forceLayout);
			expect(solver.mock.calls.length > 0).toBe(forceLayout);
			expect(snapshot.positions).toEqual(baseline);
		}
		await solve(false, 2);
		expect(solver).toHaveBeenCalled();
		solver.mockClear();
		graph.setEdgeAttribute('A-to-B', 'hidden', true);
		await solve(false, 2);
		expect(solver).toHaveBeenCalled();
		solver.mockRestore();
	});

	it('restores the Multilevel stress baseline despite dragged snapshot positions', async () => {
		const graph = new GraphologyAdapter(palette).fromProjection(
			bundledProjection,
			new Map(),
		);
		const snapshot = createLayoutSnapshot();
		const solver = vi.spyOn(MultilevelStressLayout.prototype, 'apply');
		const solve = (forceLayout: boolean, graphSpacing = 1) =>
			applyStableLayout(graph, snapshot, [], {
				mode: 'graph',
				networkLayout: 'multilevel-stress',
				forceLayout,
				graphSpacing,
				graphForceSettings: DEFAULT_GRAPH_FORCE_SETTINGS,
				flowEdgeStyle: 'straight',
				flowDirection: 'LR',
				flowLayerSpacing: 1,
				flowLaneSpacing: 1,
				arcSpacing: 1,
				arcDirection: 'right',
				arcLabelAngle: 'auto',
				nodeSort: 'name',
				nodeSortDirection: 'asc',
			});
		await solve(false);
		const baseline = new Map(snapshot.positions);
		for (const forceLayout of [true, false]) {
			graph.forEachNode((id) => {
				graph.mergeNodeAttributes(id, { x: 900, y: -200 });
				snapshot.positions.set(id, { x: 900, y: -200 });
			});
			solver.mockClear();
			await solve(forceLayout);
			expect(solver.mock.calls.length > 0).toBe(forceLayout);
			expect(snapshot.positions).toEqual(baseline);
		}
		await solve(false, 2);
		expect(solver).toHaveBeenCalled();
		solver.mockClear();
		graph.setEdgeAttribute('A-to-B', 'hidden', true);
		await solve(false, 2);
		expect(solver).toHaveBeenCalled();
		solver.mockRestore();
	});

	it('keys layout snapshots by mode-specific layout inputs', () => {
		expect(
			getLayoutSnapshotKey({
				activeChartId: 'map',
				mode: 'graph',
				arcDirection: 'right',
				nodeSort: 'name',
				nodeSortDirection: 'asc',
				flowEdgeStyle: 'straight',
				flowDirection: 'LR',
			}),
		).toBe('map-graph');
		expect(
			getLayoutSnapshotKey({
				activeChartId: 'map',
				mode: 'arc',
				arcDirection: 'left',
				nodeSort: 'degree',
				nodeSortDirection: 'desc',
				flowEdgeStyle: 'straight',
				flowDirection: 'LR',
			}),
		).toBe('map-arc-left-degree-desc');
		expect(
			getLayoutSnapshotKey({
				activeChartId: 'map',
				mode: 'flow',
				arcDirection: 'right',
				nodeSort: 'name',
				nodeSortDirection: 'asc',
				flowEdgeStyle: 'orthogonal',
				flowDirection: 'TD',
			}),
		).toBe('map-flow-orthogonal-TD');
	});

	it('hydrates only manual layout modes from persisted positions', () => {
		const snapshot = createLayoutSnapshot();
		const manualLayout = {
			nodes: { 'A.md': { x: 12, y: 34 } },
			groups: [],
		};

		hydrateManualLayoutPositions(snapshot, 'graph', manualLayout);
		expect(snapshot.positions.has('A.md')).toBe(false);

		hydrateManualLayoutPositions(snapshot, 'free', manualLayout);
		expect(snapshot.positions.get('A.md')).toEqual({ x: 12, y: 34 });
	});

	it('does not publish positions from a stale layout generation', async () => {
		const graph = new GraphologyAdapter(palette).fromProjection(projection);
		const snapshot = createLayoutSnapshot();

		await applyStableLayout(graph, snapshot, [], {
			mode: 'free',
			forceLayout: false,
			graphSpacing: 1,
			graphForceSettings: DEFAULT_GRAPH_FORCE_SETTINGS,
			flowEdgeStyle: 'straight',
			flowDirection: 'LR',
			flowLayerSpacing: 1,
			flowLaneSpacing: 1,
			arcSpacing: 1,
			arcDirection: 'right',
			arcLabelAngle: 'auto',
			nodeSort: 'name',
			nodeSortDirection: 'asc',
			isStale: () => true,
		});

		expect(snapshot.positions.size).toBe(0);
	});

	it('reuses snapshots for the same layout key', () => {
		const store = new LayoutSnapshotStore();
		const first = store.get({
			activeChartId: 'map',
			mode: 'graph',
			arcDirection: 'right',
			nodeSort: 'name',
			nodeSortDirection: 'asc',
			flowEdgeStyle: 'straight',
			flowDirection: 'LR',
		});
		const second = store.get({
			activeChartId: 'map',
			mode: 'graph',
			arcDirection: 'right',
			nodeSort: 'degree',
			nodeSortDirection: 'desc',
			flowEdgeStyle: 'orthogonal',
			flowDirection: 'TD',
		});

		expect(second).toBe(first);
	});

	it('preserves flow layout and places only new connected nodes on edge-only changes', async () => {
		const positions = new Map<string, GraphPosition>([
			['A.md', { x: 0, y: 0 }],
		]);
		const graph = new GraphologyAdapter(palette).fromProjection(
			projection,
			positions,
		);
		const snapshot = createLayoutSnapshot();
		snapshot.positions.set('A.md', { x: 0, y: 0 });

		await applyStableLayout(graph, snapshot, ['B.md'], {
			mode: 'flow',
			forceLayout: false,
			graphSpacing: 1,
			graphForceSettings: DEFAULT_GRAPH_FORCE_SETTINGS,
			flowEdgeStyle: 'straight',
			flowDirection: 'LR',
			flowLayerSpacing: 1,
			flowLaneSpacing: 1,
			arcSpacing: 1,
			arcDirection: 'right',
			arcLabelAngle: 'auto',
			nodeSort: 'name',
			nodeSortDirection: 'asc',
			groups: [
				{
					id: 'research',
					name: 'Research',
					color: '#7c6ff0',
					mode: 'manual',
					padding: 0.32,
				},
			],
			groupByNode: new Map([
				['A.md', 'research'],
				['B.md', 'research'],
			]),
		});

		expect(graph.getNodeAttributes('B.md')).toMatchObject({
			x: 220,
			y: 0,
			fixed: false,
		});
		expect(snapshot.positions.get('B.md')).toEqual({ x: 220, y: 0 });
		expect(snapshot.edgeIds).toEqual(new Set(['A-to-B']));
		expect(snapshot.groupGeometries).toEqual([
			expect.objectContaining({
				kind: 'flow-container',
				groupId: 'research',
			}),
		]);
	});

	it('applies bundled routing through stable Flow layout orchestration', async () => {
		const graph = new GraphologyAdapter(palette).fromProjection(
			bundledProjection,
			new Map([
				['A.md', { x: 0, y: 0 }],
				['B.md', { x: 200, y: -60 }],
				['C.md', { x: 200, y: 60 }],
			]),
		);
		const snapshot = createLayoutSnapshot();
		for (const [nodeId, position] of [
			['A.md', { x: 0, y: 0 }],
			['B.md', { x: 200, y: -60 }],
			['C.md', { x: 200, y: 60 }],
		] as const) {
			snapshot.positions.set(nodeId, position);
		}

		await applyStableLayout(graph, snapshot, [], {
			mode: 'flow',
			forceLayout: false,
			graphSpacing: 1,
			graphForceSettings: DEFAULT_GRAPH_FORCE_SETTINGS,
			flowEdgeStyle: 'bundled',
			flowDirection: 'LR',
			flowLayerSpacing: 1,
			flowLaneSpacing: 1,
			arcSpacing: 1,
			arcDirection: 'right',
			arcLabelAngle: 'auto',
			nodeSort: 'name',
			nodeSortDirection: 'asc',
		});

		expect(graph.hasEdge('A-to-B')).toBe(true);
		expect(graph.hasEdge('A-to-C')).toBe(true);
		expect(graph.order).toBe(3);
		expect(graph.size).toBe(2);
		const path = snapshot.edgeRoutes?.get('A-to-B');
		expect(path?.commands.length).toBeGreaterThanOrEqual(4);
		expect(path?.labelSegment).toBe(path!.commands.length - 2);
		expect(snapshot.orthogonalRoutes.size).toBe(2);
	});

	it('applies Curve routing without changing existing Flow positions', async () => {
		const positions = new Map<string, GraphPosition>([
			['A.md', { x: 0, y: 0 }],
			['B.md', { x: 160, y: 0 }],
		]);
		const graph = new GraphologyAdapter(palette).fromProjection(
			projection,
			positions,
		);
		const snapshot = createLayoutSnapshot();
		for (const [nodeId, position] of positions) {
			snapshot.positions.set(nodeId, position);
		}

		await applyStableLayout(graph, snapshot, [], {
			mode: 'flow',
			forceLayout: false,
			graphSpacing: 1,
			graphForceSettings: DEFAULT_GRAPH_FORCE_SETTINGS,
			flowEdgeStyle: 'curve',
			flowDirection: 'LR',
			flowLayerSpacing: 1,
			flowLaneSpacing: 1,
			arcSpacing: 1,
			arcDirection: 'right',
			arcLabelAngle: 'auto',
			nodeSort: 'name',
			nodeSortDirection: 'asc',
		});

		expect(graph.getNodeAttributes('A.md')).toMatchObject({ x: 0, y: 0 });
		expect(graph.getNodeAttributes('B.md')).toMatchObject({ x: 160, y: 0 });
		expect(graph.hasEdge('A-to-B')).toBe(true);
		expect(graph.order).toBe(2);
		expect(
			snapshot.edgeRoutes?.get('A-to-B')?.commands.length,
		).toBeGreaterThan(1);
		expect(
			graph
				.edges()
				.some(
					(edge) => graph.getEdgeAttribute(edge, 'type') === 'arrow',
				),
		).toBe(true);
	});

	it('reruns graph layout when force layout is requested', async () => {
		const positions = new Map<string, GraphPosition>([
			['A.md', { x: 100, y: 100 }],
			['B.md', { x: 200, y: 100 }],
		]);
		const graph = new GraphologyAdapter(palette).fromProjection(
			projection,
			positions,
		);
		const snapshot = createLayoutSnapshot();
		for (const [nodeId, position] of positions) {
			snapshot.positions.set(nodeId, position);
		}

		await applyStableLayout(graph, snapshot, [], {
			mode: 'graph',
			forceLayout: true,
			graphSpacing: 1,
			graphForceSettings: DEFAULT_GRAPH_FORCE_SETTINGS,
			flowEdgeStyle: 'straight',
			flowDirection: 'LR',
			flowLayerSpacing: 1,
			flowLaneSpacing: 1,
			arcSpacing: 1,
			arcDirection: 'right',
			arcLabelAngle: 'auto',
			nodeSort: 'name',
			nodeSortDirection: 'asc',
		});

		expect(graph.getNodeAttributes('A.md')).not.toMatchObject({
			x: 100,
			y: 100,
		});
		expect(snapshot.positions.get('A.md')).toEqual({
			x: graph.getNodeAttribute('A.md', 'x'),
			y: graph.getNodeAttribute('A.md', 'y'),
		});
	});

	it('publishes dynamic group members for Graph layouts', async () => {
		const graph = new GraphologyAdapter(palette).fromProjection(projection);
		const snapshot = createLayoutSnapshot();

		await applyStableLayout(graph, snapshot, [], {
			mode: 'graph',
			forceLayout: false,
			graphSpacing: 1,
			graphForceSettings: DEFAULT_GRAPH_FORCE_SETTINGS,
			flowEdgeStyle: 'straight',
			flowDirection: 'LR',
			flowLayerSpacing: 1,
			flowLaneSpacing: 1,
			arcSpacing: 1,
			arcDirection: 'right',
			arcLabelAngle: 'auto',
			nodeSort: 'name',
			nodeSortDirection: 'asc',
			groups: [
				{
					id: 'research',
					name: 'Research',
					color: '#7c6ff0',
					mode: 'manual',
					padding: 0.32,
				},
			],
			groupByNode: new Map([
				['A.md', 'research'],
				['B.md', 'research'],
			]),
		});

		expect(snapshot.groupGeometries).toEqual([
			expect.objectContaining({
				kind: 'graph-container',
				groupId: 'research',
				nodeIds: ['A.md', 'B.md'],
			}),
		]);
	});

	it('publishes halo members without changing Free positions', async () => {
		const positions = new Map<string, GraphPosition>([
			['A.md', { x: 10, y: 20 }],
			['B.md', { x: 30, y: 40 }],
		]);
		const graph = new GraphologyAdapter(palette).fromProjection(
			projection,
			positions,
		);
		const snapshot = createLayoutSnapshot();

		await applyStableLayout(graph, snapshot, [], {
			mode: 'free',
			forceLayout: false,
			graphSpacing: 1,
			graphForceSettings: DEFAULT_GRAPH_FORCE_SETTINGS,
			flowEdgeStyle: 'straight',
			flowDirection: 'LR',
			flowLayerSpacing: 1,
			flowLaneSpacing: 1,
			arcSpacing: 1,
			arcDirection: 'right',
			arcLabelAngle: 'auto',
			nodeSort: 'name',
			nodeSortDirection: 'asc',
			groups: [
				{
					id: 'research',
					name: 'Research',
					color: '#7c6ff0',
					mode: 'manual',
					padding: 0.32,
				},
			],
			groupByNode: new Map([
				['A.md', 'research'],
				['B.md', 'research'],
			]),
		});

		expect(graph.getNodeAttributes('A.md')).toMatchObject({ x: 10, y: 20 });
		expect(graph.getNodeAttributes('B.md')).toMatchObject({ x: 30, y: 40 });
		expect(snapshot.groupGeometries).toEqual([
			expect.objectContaining({
				kind: 'member-halos',
				groupId: 'research',
				nodeIds: ['A.md', 'B.md'],
			}),
		]);
	});
});

function node(id: string, title: string): GraphProjection['nodes'][number] {
	return {
		id,
		path: id,
		title,
		folder: '',
		domains: [],
		tags: [],
	};
}
