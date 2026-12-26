import { cleanGroupingOverrides } from '@/query/group-ownership';
import type {
	GraphProjection,
	KnowledgeIndex,
	MetaGraphChart,
	WorkspaceState,
} from '@/core/types';
import { normalizeCubeChartState } from '@/workspace/state/manual-layout/cube-layout';
import { cloneSerializable } from '@/workspace/state/persistence';
import { pruneMissingCuratedFiles } from '@/workspace/state/curated-state';
import type { WorkspaceIndexSnapshot } from '@/workspace/services/query-service';

export function applyWorkspaceIndexSnapshotToState(
	state: WorkspaceState,
	indexSnapshot: WorkspaceIndexSnapshot,
	forceLayout: boolean,
): WorkspaceState {
	const pruned = pruneMissingCuratedFiles(
		state.charts,
		indexSnapshot.index.nodes,
	);
	let charts = pruned;
	pruned.forEach((chart, index) => {
		const grouping = cleanGroupingOverrides(
			chart.grouping,
			indexSnapshot.index.nodes,
		);
		if (grouping === chart.grouping) return;
		if (charts === pruned) charts = pruned.slice();
		charts[index] = { ...chart, grouping };
	});
	const activeChart = charts.find(
		(chart) => chart.id === state.activeChartId,
	);
	return {
		...state,
		charts,
		curated: activeChart?.curated ?? state.curated,
		grouping: activeChart?.grouping ?? state.grouping,
		layoutRevision: state.layoutRevision + (forceLayout ? 1 : 0),
		availableFolders: indexSnapshot.availableFolders,
		availableTags: indexSnapshot.availableTags,
		availableDomains: indexSnapshot.availableDomains,
	};
}

export function applyWorkspaceProjectionToState(
	state: WorkspaceState,
	projection: GraphProjection,
): WorkspaceState {
	const selectedNodeId =
		state.selectedNodeId &&
		projection.nodes.some((node) => node.id === state.selectedNodeId)
			? state.selectedNodeId
			: undefined;
	return withCubeLayout({ ...state, projection, selectedNodeId }, projection);
}

export type WorkspaceProjector = (
	index: KnowledgeIndex,
	state: WorkspaceState,
) => GraphProjection;

export function projectWorkspaceState(
	state: WorkspaceState,
	index: KnowledgeIndex,
	projector: WorkspaceProjector,
): WorkspaceState {
	return applyWorkspaceProjectionToState(state, projector(index, state));
}

function withCubeLayout(
	state: WorkspaceState,
	projection: GraphProjection,
): WorkspaceState {
	const activeChart = state.charts.find(
		(chart) => chart.id === state.activeChartId,
	);
	if (!activeChart || activeChart.type !== 'cube') {
		return state;
	}
	const normalized = normalizeCubeChartState(
		activeChart.layout,
		activeChart.grouping,
		projection.nodes.map((node) => node.id),
	);
	const nextChart = {
		...activeChart,
		layout: normalized.layout,
		grouping: normalized.grouping,
	};
	if (cubeChartStateEqual(activeChart, nextChart)) {
		return state;
	}
	return {
		...state,
		charts: updateChart(state.charts, nextChart),
		grouping: cloneSerializable(normalized.grouping),
		manualLayout: cloneSerializable(
			normalized.layout.manual ?? { nodes: {}, groups: [] },
		),
		layoutRevision: state.layoutRevision + 1,
	};
}

function cubeChartStateEqual(
	current: MetaGraphChart,
	next: MetaGraphChart,
): boolean {
	return (
		JSON.stringify(current.grouping) === JSON.stringify(next.grouping) &&
		JSON.stringify(current.layout.manual) ===
			JSON.stringify(next.layout.manual)
	);
}

function updateChart(
	charts: MetaGraphChart[],
	nextChart: MetaGraphChart,
): MetaGraphChart[] {
	return charts.map((chart) =>
		chart.id === nextChart.id ? nextChart : chart,
	);
}
