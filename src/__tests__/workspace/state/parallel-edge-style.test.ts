import { describe, expect, it } from 'vitest';
import { createWorkspaceState } from '@/workspace/state/workspace-state';
import { setParallelEdgeStyleInState } from '@/workspace/state/chart-settings';
import {
	analyzeWorkspaceStateChanges,
	createWorkspaceRenderBaseline,
} from '@/ui/workspace/change-tracker';
import {
	createPersistenceContextFromV1,
	serializeWorkspaceStateV2,
	parsePersistedMetaGraphDocumentV2,
} from '@/workspace/meta-graph-v2/codec';
import { createDefaultMetaGraphDocument } from '@/workspace/meta-graph-model';

describe('parallel edge style', () => {
	it('defaults missing Network settings to curves and retains explicit legacy curves', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		const context = createPersistenceContextFromV1(document);
		const saved = serializeWorkspaceStateV2(
			createWorkspaceState(200, 1.5, document),
			context,
		);
		expect(saved.charts[0]!.extensions?.['meta-graph']).toBeUndefined();
		const missing = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
		expect(
			missing.document.charts.map(
				(chart) => chart.display.parallelEdgeStyle,
			),
		).toEqual(['curve', 'straight', 'straight']);
		saved.charts[0]!.extensions = {
			'meta-graph': { parallelEdgeStyle: 'curve' },
		};
		const legacy = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
		const state = createWorkspaceState(200, 1.5, legacy.document);
		expect(state.parallelEdgeStyle).toBe('curve');
		expect(
			serializeWorkspaceStateV2(state, legacy.persistence).charts[0]!
				.extensions,
		).toMatchObject({
			'meta-graph': { parallelEdgeStyle: 'curve' },
		});
	});

	it('round trips per chart and switches without rebuilding or layout', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		const state = createWorkspaceState(200, 1.5, document);
		const next = setParallelEdgeStyleInState(state, 'straight');
		expect(state.parallelEdgeStyle).toBe('curve');
		expect(next.parallelEdgeStyle).toBe('straight');
		expect(next.charts[0]!.layout).toBe(state.charts[0]!.layout);
		const changes = analyzeWorkspaceStateChanges(
			next,
			state,
			createWorkspaceRenderBaseline(state),
		);
		expect(changes.parallelEdgeStyleChanged).toBe(true);
		expect(changes.shouldRebuild).toBe(false);
		expect(changes.forceLayout).toBe(false);
		const saved = serializeWorkspaceStateV2(
			next,
			createPersistenceContextFromV1(document),
		);
		expect(saved.charts[0]!.extensions).toMatchObject({
			'meta-graph': { parallelEdgeStyle: 'straight' },
		});
		const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
		expect(
			createWorkspaceState(200, 1.5, parsed.document).parallelEdgeStyle,
		).toBe('straight');
		const curved = setParallelEdgeStyleInState(next, 'curve');
		expect(
			serializeWorkspaceStateV2(curved, parsed.persistence).charts[0]!
				.extensions?.['meta-graph'],
		).toBeUndefined();
	});
});
