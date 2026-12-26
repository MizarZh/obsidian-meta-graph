import { describe, expect, it } from 'vitest';
import {
	createWorkspaceRuntimeGraph,
	syncWorkspaceRuntimeGraphStyles,
} from '@/ui/workspace/runtime-graph';
import { createWorkspaceState } from '@/workspace/state/workspace-state';
import { setMergeReciprocalEdgesInState } from '@/workspace/state/chart-settings';
import { createDefaultMetaGraphDocument } from '@/workspace/meta-graph-model';
import {
	createPersistenceContextFromV1,
	parsePersistedMetaGraphDocumentV2,
	serializeWorkspaceStateV2,
} from '@/workspace/meta-graph-v2/codec';
import {
	analyzeWorkspaceStateChanges,
	createWorkspaceRenderBaseline,
} from '@/ui/workspace/change-tracker';
import { assignParallelEdgeLanes } from '@/graph/model/parallel-edges';
import { toG6Data } from '@/graph/renderers/g6/g6-data';
import { isCanvasParallelEdge } from '@/graph/renderers/sigma/sigma-parallel-edge-policy';
import { getEdgeFocusPriority } from '@/graph/renderers/sigma/sigma-parallel-edge-layer';
import type { GraphProjection } from '@/core/types';

const palette = {
	node: '#111111',
	selected: '#222222',
	edge: '#333333',
	mutedNode: '#444444',
	mutedEdge: '#555555',
	label: '#666666',
	labelBackground: '#ffffff',
};
function setup(a = 'next', b = 'prerequisite') {
	const projection: GraphProjection = {
		nodes: ['A', 'B'].map((id) => ({
			id,
			path: id,
			title: id,
			folder: '',
			domains: [],
			tags: [],
		})),
		edges: [a, b].map((relation, i) => ({
			id: i ? 'r' : 'p',
			source: i ? 'B' : 'A',
			target: i ? 'A' : 'B',
			directed: true,
			relation,
			sourceField: relation,
			sourcePath: i ? 'B' : 'A',
		})),
		rootIds: new Set<string>(),
	};
	const state = createWorkspaceState(200);
	const enabled = setMergeReciprocalEdgesInState(state, true);
	const graph = createWorkspaceRuntimeGraph(
		projection,
		new Map(),
		state,
		palette,
	);
	return { graph, state, enabled, projection };
}
describe('reciprocal relationship display', () => {
	it.each([
		['related', 'related', true],
		['next', 'prerequisite', false],
	] as const)(
		'combines %s and %s without removing either logical direction',
		(a, b, double) => {
			const { graph, state, enabled, projection } = setup(a, b);
			expect(graph.getEdgeAttribute('p', 'parallelCount')).toBe(2);
			syncWorkspaceRuntimeGraphStyles(
				graph,
				projection,
				enabled,
				palette,
			);
			expect(graph.size).toBe(2);
			expect(graph.getEdgeAttributes('p')).toMatchObject({
				mergedReverse: 'r',
				parallelCount: 1,
			});
			expect(graph.getEdgeAttributes('r')).toMatchObject({
				mergedInto: 'p',
				hidden: false,
			});
			expect(
				isCanvasParallelEdge(graph.getEdgeAttributes('p'), ['A', 'B']),
			).toBe(true);
			expect(
				getEdgeFocusPriority(
					{
						edgeId: 'p',
						mergedReverse: 'r',
						source: 'A',
						target: 'B',
					},
					{ selectedEdgeId: 'r' },
				),
			).toBe(3);
			const data = toG6Data(graph);
			expect(data.edges.find((e) => e.id === 'p')?.style).toMatchObject({
				startArrow: double,
				endArrow: true,
				visibility: 'visible',
			});
			expect(data.edges.find((e) => e.id === 'r')?.style.visibility).toBe(
				'hidden',
			);
			graph.setEdgeAttribute('p', 'hidden', true);
			expect(assignParallelEdgeLanes(graph)).toContain('r');
			expect(graph.getEdgeAttribute('r', 'mergedInto')).toBeUndefined();
			graph.setEdgeAttribute('p', 'hidden', false);
			graph.setEdgeAttribute('r', 'color', '#123456');
			assignParallelEdgeLanes(graph);
			expect(graph.getEdgeAttribute('p', 'parallelCount')).toBe(2);
			syncWorkspaceRuntimeGraphStyles(graph, projection, state, palette);
			expect(
				graph.getEdgeAttribute('p', 'mergedReverse'),
			).toBeUndefined();
		},
	);
	it('keeps unrelated fields separate', () => {
		const { graph, enabled, projection } = setup('up', 'related');
		syncWorkspaceRuntimeGraphStyles(graph, projection, enabled, palette);
		expect(graph.getEdgeAttribute('p', 'parallelCount')).toBe(2);
	});
	it('persists the opt-in without forcing a layout or changing other charts', () => {
		const doc = createDefaultMetaGraphDocument(200, 1.5);
		const state = createWorkspaceState(200, 1.5, doc);
		const next = setMergeReciprocalEdgesInState(state, true);
		expect(
			analyzeWorkspaceStateChanges(
				next,
				state,
				createWorkspaceRenderBaseline(state),
			),
		).toMatchObject({
			styleRulesChanged: true,
			shouldRebuild: false,
			forceLayout: false,
		});
		const saved = serializeWorkspaceStateV2(
			next,
			createPersistenceContextFromV1(doc),
		);
		const reopened = parsePersistedMetaGraphDocumentV2(
			saved,
			200,
			1.5,
		).document;
		expect(
			reopened.charts.map((c) => c.display.mergeReciprocalEdges),
		).toEqual([true, false, false]);
	});
});
