import {
	normalizeFlowBranchFade,
	normalizeFlowLayoutKind,
	type WorkspaceState,
} from '@/core/types';
import type { GraphForceSettings } from '@/layouts/force-layout';

export function getWorkspaceGraphForceSettings(
	state: Pick<
		WorkspaceState,
		| 'graphCenterForce'
		| 'graphRepelForce'
		| 'graphLinkForce'
		| 'graphDragLinkForce'
		| 'graphReturnForce'
		| 'graphLinkDistance'
	>,
): GraphForceSettings {
	return {
		centerForce: state.graphCenterForce,
		repelForce: state.graphRepelForce,
		linkForce: state.graphLinkForce,
		dragLinkForce: state.graphDragLinkForce,
		returnForce: state.graphReturnForce,
		linkDistance: state.graphLinkDistance,
	};
}

export function getPlanarParallelEdgeStyle(
	state: Pick<WorkspaceState, 'mode' | 'parallelEdgeStyle'>,
): 'straight' | 'curve' {
	return state.mode === 'graph'
		? (state.parallelEdgeStyle ?? 'curve')
		: 'straight';
}

export function hasFlowTextNodes(state: WorkspaceState): boolean {
	return (
		state.mode === 'flow' &&
		state.charts.find((chart) => chart.id === state.activeChartId)?.layout
			.flowTextNodes === true
	);
}

export function isFlowSimplified(state: WorkspaceState): boolean {
	return (
		state.mode === 'flow' &&
		state.charts.find((chart) => chart.id === state.activeChartId)?.layout
			.flowSimplifyEdges === true
	);
}

export function getFlowBranchFade(state: WorkspaceState): number {
	if (state.mode !== 'flow') return 0;
	const layout = state.charts.find(
		(chart) => chart.id === state.activeChartId,
	)?.layout;
	return layout?.flowLayout === 'stable-layered'
		? normalizeFlowBranchFade(layout.flowBranchFade)
		: 0;
}

export function getFlowLayout(
	state: WorkspaceState,
): import('@/core/types').FlowLayoutKind {
	if (state.mode !== 'flow') return 'elk';
	return normalizeFlowLayoutKind(
		state.charts.find((chart) => chart.id === state.activeChartId)?.layout
			.flowLayout,
	);
}

export function getNetworkLayout(
	state: WorkspaceState,
): import('@/core/types').NetworkLayoutKind {
	return state.mode === 'graph' &&
		state.charts.find((chart) => chart.id === state.activeChartId)?.layout
			.networkLayout === 'multilevel-stress'
		? 'multilevel-stress'
		: 'force-atlas';
}

export function isStableNetworkEnabled(state: WorkspaceState): boolean {
	return (
		state.mode === 'graph' &&
		state.charts.find((chart) => chart.id === state.activeChartId)?.layout
			.stableLayout === true
	);
}
