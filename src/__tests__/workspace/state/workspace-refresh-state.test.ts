import { isWorkspaceInteractionOnlyChange } from '@/ui/workspace/autosave';
import { describe, expect, it, vi } from 'vitest';
import type { GraphProjection, KnowledgeIndex } from '@/core/types';
import {
	applyWorkspaceIndexSnapshotToState,
	applyWorkspaceProjectionToState,
	projectWorkspaceState,
} from '@/workspace/runtime/refresh-state';
import {
	addGroupInState,
	updateGroupInState,
	moveNodesToGroupInState,
} from '@/workspace/state/manual-layout-state';
import { addCuratedFileInState } from '@/workspace/actions/curated-actions';
import { setActiveChartTypeInState } from '@/workspace/state/chart-state';
import { createWorkspaceState } from '@/workspace/state/workspace-state';

describe('workspace refresh state', () => {
	it('refreshes index and projection without enumerating paths or scheduling a document save', () => {
		const state = addCuratedFileInState(
			createWorkspaceState(100),
			'Existing.md',
		).state;
		const index = createIndex(['Existing.md']);
		const keys = vi.spyOn(index.nodes, 'keys');
		const snapshot = {
			index,
			unresolvedLinks: [],
			metadataSources: [],
			availableFolders: ['Folder'],
			availableTags: ['tag'],
			availableDomains: ['domain'],
		};
		const refreshed = applyWorkspaceIndexSnapshotToState(
			state,
			snapshot,
			true,
		);
		const projected = applyWorkspaceProjectionToState(
			refreshed,
			createProjection(['Existing.md']),
		);
		expect(keys).not.toHaveBeenCalled();
		expect(projected.charts).toBe(state.charts);
		expect(isWorkspaceInteractionOnlyChange(projected, state)).toBe(true);
	});

	it('applies index metadata and prunes missing curated files', () => {
		const state = addCuratedFileInState(
			createWorkspaceState(100),
			'Missing.md',
		).state;
		const index = createIndex(['Existing.md']);

		const nextState = applyWorkspaceIndexSnapshotToState(
			state,
			{
				index,
				unresolvedLinks: [],
				metadataSources: [],
				availableFolders: ['Folder'],
				availableTags: ['tag'],
				availableDomains: ['domain'],
			},
			true,
		);

		expect(isWorkspaceInteractionOnlyChange(nextState, state)).toBe(false);
		expect(nextState.curated.files).toEqual([]);
		expect(nextState.layoutRevision).toBe(state.layoutRevision + 1);
		expect(nextState.availableFolders).toEqual(['Folder']);
		expect(nextState.availableTags).toEqual(['tag']);
		expect(nextState.availableDomains).toEqual(['domain']);
	});

	it('removes stale rule overrides from persisted charts and active state on refresh', () => {
		let state = addGroupInState(createWorkspaceState(100));
		const groupId = state.grouping.groups[0]!.id;
		state = moveNodesToGroupInState(state, ['A.md'], groupId);
		state = updateGroupInState(state, groupId, {
			mode: 'rule',
			rule: { id: 'root', kind: 'group', mode: 'all', children: [] },
		});
		const next = applyWorkspaceIndexSnapshotToState(
			state,
			{
				index: createIndex(['A.md']),
				unresolvedLinks: [],
				metadataSources: [],
				availableFolders: [],
				availableTags: [],
				availableDomains: [],
			},
			false,
		);
		expect(isWorkspaceInteractionOnlyChange(next, state)).toBe(false);
		expect(next.grouping.overrides).toEqual({});
		expect(
			next.charts.find((chart) => chart.id === next.activeChartId)
				?.grouping.overrides,
		).toEqual({});
	});

	it('drops selection when projected nodes no longer contain it', () => {
		const state = {
			...createWorkspaceState(100),
			selectedNodeId: 'Missing.md',
		};

		const nextState = applyWorkspaceProjectionToState(
			state,
			createProjection(['Existing.md']),
		);

		expect(nextState.selectedNodeId).toBeUndefined();
		expect(nextState.projection?.nodes.map((node) => node.id)).toEqual([
			'Existing.md',
		]);
	});

	it('projects state through a supplied projector', () => {
		const state = createWorkspaceState(100);
		const index = createIndex(['A.md']);

		const nextState = projectWorkspaceState(state, index, () =>
			createProjection(['A.md']),
		);

		expect(nextState.projection?.nodes[0]?.id).toBe('A.md');
	});

	it('normalizes cube layout for projected nodes', () => {
		const cubeState = setActiveChartTypeInState(
			createWorkspaceState(100),
			'cube',
		).state;

		const nextState = applyWorkspaceProjectionToState(
			cubeState,
			createProjection(['A.md']),
		);

		expect(nextState.manualLayout.nodes['A.md']).toEqual({
			x: expect.any(Number),
			y: expect.any(Number),
		});
		expect(nextState.grouping.overrides['A.md']).toMatch(/^cube-/u);
		expect(nextState.grouping.groups).toHaveLength(6);
		expect(nextState.layoutRevision).toBe(cubeState.layoutRevision + 1);
	});
});

function createIndex(ids: string[]): KnowledgeIndex {
	return {
		nodes: new Map(ids.map((id) => [id, node(id)])),
		edges: new Map(),
		outgoing: new Map(),
		incoming: new Map(),
	};
}

function createProjection(ids: string[]): GraphProjection {
	return {
		nodes: ids.map(node),
		edges: [],
		rootIds: new Set(ids),
	};
}

function node(id: string): GraphProjection['nodes'][number] {
	return {
		id,
		path: id,
		title: id.replace(/\.md$/u, ''),
		folder: '',
		domains: [],
		tags: [],
	};
}
