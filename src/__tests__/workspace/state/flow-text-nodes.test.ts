import { describe, expect, it } from 'vitest';
import { createDefaultMetaGraphDocument } from '@/workspace/meta-graph-model';
import { createWorkspaceState } from '@/workspace/state/workspace-state';
import {
	setFlowTextNodesInState,
	setLabelSizeInState,
} from '@/workspace/state/chart-settings';
import { hasFlowTextNodes } from '@/ui/workspace/graph-settings';
import {
	analyzeWorkspaceStateChanges,
	createWorkspaceRenderBaseline,
} from '@/ui/workspace/change-tracker';
import {
	createPersistenceContextFromV1,
	parsePersistedMetaGraphDocumentV2,
	serializeWorkspaceStateV2,
} from '@/workspace/meta-graph-v2/codec';
import {
	createWorkspaceRuntimeGraph,
	syncWorkspaceRuntimeGraphStyles,
} from '@/ui/workspace/runtime-graph';
import type { GraphProjection } from '@/core/types';

function fixture() {
	const document = createDefaultMetaGraphDocument(200, 1.5);
	document.charts[0]!.type = 'flow';
	return { document, state: createWorkspaceState(200, 1.5, document) };
}

describe('Flow text node setting', () => {
	it('defaults off and ignores attempts to enable it outside Flow', () => {
		const state = createWorkspaceState(200);
		expect(hasFlowTextNodes(state)).toBe(false);
		expect(setFlowTextNodesInState(state, true)).toBe(state);
	});
	it('persists per chart through extensions and removes disabled/invalid values', () => {
		const { document, state } = fixture();
		const enabled = setFlowTextNodesInState(state, true);
		const saved = serializeWorkspaceStateV2(
			enabled,
			createPersistenceContextFromV1(document),
		);
		expect(saved.charts[0]?.extensions?.['meta-graph']).toMatchObject({
			flowTextNodes: true,
		});
		expect(
			saved.charts[1]?.extensions?.['meta-graph'] ?? {},
		).not.toHaveProperty('flowTextNodes');
		const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
		const restored = createWorkspaceState(200, 1.5, parsed.document);
		expect(hasFlowTextNodes(restored)).toBe(true);
		const disabled = serializeWorkspaceStateV2(
			setFlowTextNodesInState(restored, false),
			parsed.persistence,
		);
		expect(
			disabled.charts[0]?.extensions?.['meta-graph'] ?? {},
		).not.toHaveProperty('flowTextNodes');
		saved.charts[0]!.extensions = {
			'meta-graph': { flowTextNodes: 'true' },
		};
		expect(
			parsePersistedMetaGraphDocumentV2(saved, 200, 1.5).document
				.charts[0]?.layout.flowTextNodes,
		).not.toBe(true);
	});
	it('rebuilds and lays out only when toggling; font edits stay incremental', () => {
		const { state } = fixture();
		const enabled = setFlowTextNodesInState(state, true);
		expect(
			analyzeWorkspaceStateChanges(
				enabled,
				state,
				createWorkspaceRenderBaseline(state),
			),
		).toMatchObject({ shouldRebuild: true, forceLayout: true });
		const enlarged = setLabelSizeInState(enabled, enabled.labelSize + 4);
		expect(
			analyzeWorkspaceStateChanges(
				enlarged,
				enabled,
				createWorkspaceRenderBaseline(enabled),
			),
		).toMatchObject({
			shouldRebuild: false,
			forceLayout: false,
			labelSizeChanged: true,
		});
	});
	it('retains original node styles across runtime refreshes and disabling', () => {
		const { state } = fixture();
		const enabled = setFlowTextNodesInState(state, true);
		const projection: GraphProjection = {
			nodes: [
				{
					id: 'a',
					path: 'a.md',
					title: 'Name',
					folder: '',
					domains: [],
					tags: [],
				},
			],
			edges: [],
			rootIds: new Set(),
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
		const ordinary = createWorkspaceRuntimeGraph(
			projection,
			new Map(),
			state,
			palette,
		);
		const graph = createWorkspaceRuntimeGraph(
			projection,
			new Map(),
			enabled,
			palette,
		);
		const before = ordinary.getNodeAttributes('a');
		expect(graph.getNodeAttribute('a', 'flowTextBox')).toBeDefined();
		syncWorkspaceRuntimeGraphStyles(graph, projection, enabled, palette);
		expect(graph.getNodeAttributes('a')).toMatchObject({
			type: before.type,
			size: before.size,
			label: before.label,
		});
		expect(graph.getNodeAttribute('a', 'flowTextBox')).toBeDefined();
		const disabled = createWorkspaceRuntimeGraph(
			projection,
			new Map(),
			setFlowTextNodesInState(enabled, false),
			palette,
		);
		expect(disabled.getNodeAttributes('a')).toEqual(before);
	});
});
