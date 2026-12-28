import { normalizeNodeBadges } from '@/workspace/meta-graph/node-badges';
import { normalizeOverlayLayout } from '@/workspace/meta-graph/overlay-layout';
import { getActiveChart } from '@/workspace/state/chart-selectors';
import { normalizeTimeline } from '@/graph/timeline';
import { normalizeFlowBranchFade, type TimelineConfig } from '@/core/types';
import type {
	ArcDirection,
	ArcLabelAngle,
	FlowDirection,
	FlowEdgeStyle,
	FlowRelationRule,
	LabelPosition,
	LayoutNodeSort,
	LayoutSortDirection,
	MetaGraphChart,
	ThreeLabelResolution,
	WorkspaceState,
} from '@/core/types';
import {
	clampUnitInterval,
	clampCubeFaceOpacity,
	clampCubeSize,
	normalizeForceSetting,
	normalizeFlowCornerRadius,
} from '@/workspace/meta-graph/chart-parameters';
import { normalizeLabelMaxWidth } from '@/graph/label-text';
import { updateActiveChartState } from '@/workspace/state/state-updaters';
import { DEFAULT_GRAPH_FORCE_SETTINGS } from '@/layouts/force-layout';

export type GraphForceSettingKey =
	| 'centerForce'
	| 'repelForce'
	| 'linkForce'
	| 'dragLinkForce'
	| 'returnForce'
	| 'linkDistance';
type ChartDisplayKey = keyof MetaGraphChart['display'];

export function setFlowEdgeStyleInState(
	state: WorkspaceState,
	flowEdgeStyle: FlowEdgeStyle,
): WorkspaceState {
	return updateActiveChartLayout(state, { edgeStyle: flowEdgeStyle });
}

export function setFlowDirectionInState(
	state: WorkspaceState,
	flowDirection: FlowDirection,
): WorkspaceState {
	return updateActiveChartLayout(state, { direction: flowDirection });
}

export function setFlowRelationRulesInState(
	state: WorkspaceState,
	flowRelationRules: FlowRelationRule[],
): WorkspaceState {
	return updateActiveChartLayout(
		state,
		{ flowRelationRules: flowRelationRules.map((rule) => ({ ...rule })) },
		true,
	);
}

export function setArcDirectionInState(
	state: WorkspaceState,
	arcDirection: ArcDirection,
): WorkspaceState {
	return updateActiveChartLayout(state, { arcDirection }, true);
}

export function setArcLabelAngleInState(
	state: WorkspaceState,
	arcLabelAngle: ArcLabelAngle,
): WorkspaceState {
	return updateActiveChartLayout(state, { arcLabelAngle });
}

export function setLayoutNodeSortInState(
	state: WorkspaceState,
	nodeSort: LayoutNodeSort,
): WorkspaceState {
	return updateActiveChartLayout(state, { nodeSort }, true);
}

export function setLayoutSortDirectionInState(
	state: WorkspaceState,
	nodeSortDirection: LayoutSortDirection,
): WorkspaceState {
	return updateActiveChartLayout(state, { nodeSortDirection }, true);
}

export function setFadeDistanceInState(
	state: WorkspaceState,
	fadeDistance: number,
): WorkspaceState {
	return setDisplayValue(state, 'fadeDistance', fadeDistance);
}

export function setLabelSizeInState(
	state: WorkspaceState,
	labelSize: number,
): WorkspaceState {
	return setDisplayValue(state, 'labelSize', labelSize);
}

export function setScaleLabelsWithZoomInState(
	state: WorkspaceState,
	scaleLabelsWithZoom: boolean,
): WorkspaceState {
	return setDisplayValue(state, 'scaleLabelsWithZoom', scaleLabelsWithZoom);
}

export function setThreeLabelResolutionInState(
	state: WorkspaceState,
	threeLabelResolution: ThreeLabelResolution,
): WorkspaceState {
	return setDisplayValue(state, 'threeLabelResolution', threeLabelResolution);
}

export function setLabelBoldInState(
	state: WorkspaceState,
	labelBold: boolean,
): WorkspaceState {
	return setDisplayValue(state, 'labelBold', labelBold);
}

export function setLabelItalicInState(
	state: WorkspaceState,
	labelItalic: boolean,
): WorkspaceState {
	return setDisplayValue(state, 'labelItalic', labelItalic);
}

export function setLabelPositionInState(
	state: WorkspaceState,
	labelPosition: LabelPosition,
): WorkspaceState {
	return setDisplayValue(state, 'labelPosition', labelPosition);
}

export function setLabelMaxWidthInState(
	state: WorkspaceState,
	value: number,
): WorkspaceState {
	return setDisplayValue(
		state,
		'labelMaxWidth',
		normalizeLabelMaxWidth(value),
	);
}

export function setLabelOffsetInState(
	state: WorkspaceState,
	labelOffset: number,
): WorkspaceState {
	return setDisplayValue(state, 'labelOffset', Math.max(0, labelOffset));
}

export function setLabelLightTextColorInState(
	state: WorkspaceState,
	labelLightTextColor: string,
): WorkspaceState {
	return setDisplayValue(state, 'labelLightTextColor', labelLightTextColor);
}

export function setLabelLightBackgroundColorInState(
	state: WorkspaceState,
	labelLightBackgroundColor: string,
): WorkspaceState {
	return setDisplayValue(
		state,
		'labelLightBackgroundColor',
		labelLightBackgroundColor,
	);
}

export function setLabelLightBackgroundOpacityInState(
	state: WorkspaceState,
	labelLightBackgroundOpacity: number,
): WorkspaceState {
	return setDisplayValue(
		state,
		'labelLightBackgroundOpacity',
		clampUnitInterval(labelLightBackgroundOpacity),
	);
}

export function setLabelDarkTextColorInState(
	state: WorkspaceState,
	labelDarkTextColor: string,
): WorkspaceState {
	return setDisplayValue(state, 'labelDarkTextColor', labelDarkTextColor);
}

export function setLabelDarkBackgroundColorInState(
	state: WorkspaceState,
	labelDarkBackgroundColor: string,
): WorkspaceState {
	return setDisplayValue(
		state,
		'labelDarkBackgroundColor',
		labelDarkBackgroundColor,
	);
}

export function setLabelDarkBackgroundOpacityInState(
	state: WorkspaceState,
	labelDarkBackgroundOpacity: number,
): WorkspaceState {
	return setDisplayValue(
		state,
		'labelDarkBackgroundOpacity',
		clampUnitInterval(labelDarkBackgroundOpacity),
	);
}

export function setLabelDensityInState(
	state: WorkspaceState,
	labelDensity: number,
): WorkspaceState {
	const density = clampUnitInterval(labelDensity);
	return setDisplayValue(state, 'labelDensity', density);
}

export function setCubeFaceOpacityInState(
	state: WorkspaceState,
	cubeFaceOpacity: number,
): WorkspaceState {
	const opacity = clampCubeFaceOpacity(cubeFaceOpacity);
	return setDisplayValue(state, 'cubeFaceOpacity', opacity);
}

export function setMergeReciprocalEdgesInState(
	state: WorkspaceState,
	value: boolean,
): WorkspaceState {
	return setDisplayValue(state, 'mergeReciprocalEdges', value);
}

export function setParallelEdgeStyleInState(
	state: WorkspaceState,
	value: 'straight' | 'curve',
): WorkspaceState {
	return setDisplayValue(
		state,
		'parallelEdgeStyle',
		value === 'curve' ? 'curve' : 'straight',
	);
}

export function setCubeSizeInState(
	state: WorkspaceState,
	cubeSize: number,
): WorkspaceState {
	const size = clampCubeSize(cubeSize);
	return setDisplayValue(state, 'cubeSize', size);
}

export function setCubeFreeCameraInState(
	state: WorkspaceState,
	cubeFreeCamera: boolean,
): WorkspaceState {
	return setDisplayValue(state, 'cubeFreeCamera', cubeFreeCamera);
}

export function setAvoidLabelOverlapInState(
	state: WorkspaceState,
	value: boolean,
): WorkspaceState {
	return setDisplayValue(state, 'avoidLabelOverlap', value);
}

export function setForceLabelsInState(
	state: WorkspaceState,
	forceLabels: boolean,
): WorkspaceState {
	return setDisplayValue(state, 'forceLabels', forceLabels);
}

export function setNodeBadgesInState(
	state: WorkspaceState,
	value: import('@/core/types').NodeBadgeSettings,
): WorkspaceState {
	const normalized = normalizeNodeBadges(value);
	if (JSON.stringify(normalized) === JSON.stringify(state.nodeBadges))
		return state;
	return setDisplayValue(state, 'nodeBadges', normalized);
}

export function setShowLegendInState(
	state: WorkspaceState,
	showLegend: boolean,
): WorkspaceState {
	return setDisplayValue(state, 'showLegend', showLegend);
}

export function setShowMinimapInState(
	state: WorkspaceState,
	value: boolean,
): WorkspaceState {
	return setDisplayValue(state, 'showMinimap', value);
}

export function setOverlayLayoutInState(
	state: WorkspaceState,
	value: import('@/core/types/overlay').OverlayLayout,
): WorkspaceState {
	return setDisplayValue(
		state,
		'overlayLayout',
		normalizeOverlayLayout(value),
	);
}

export function setShowTraceInState(
	state: WorkspaceState,
	value: boolean,
): WorkspaceState {
	return setDisplayValue(state, 'showTrace', value);
}

export function setEnableForceLayoutInState(
	state: WorkspaceState,
	enableForceLayout: boolean,
): WorkspaceState {
	return setDisplayValue(state, 'enableForceLayout', enableForceLayout);
}

export function setGraphSpacingInState(
	state: WorkspaceState,
	graphSpacing: number,
): WorkspaceState {
	return setLayoutSpacingInState(state, graphSpacing, false);
}

export function setFlowSpacingInState(
	state: WorkspaceState,
	flowSpacing: number,
): WorkspaceState {
	const spacing = normalizeSpacing(flowSpacing);
	const chart = getActiveChart(state);
	return chart.layout.spacing === spacing &&
		chart.layout.layerSpacing === spacing &&
		chart.layout.laneSpacing === spacing
		? state
		: updateActiveChartLayout(
				state,
				{
					spacing,
					layerSpacing: spacing,
					laneSpacing: spacing,
				},
				true,
			);
}

export function setFlowLayerSpacingInState(
	state: WorkspaceState,
	flowLayerSpacing: number,
): WorkspaceState {
	return setFlowAxisSpacingInState(state, 'layerSpacing', flowLayerSpacing);
}

export function setFlowLaneSpacingInState(
	state: WorkspaceState,
	flowLaneSpacing: number,
): WorkspaceState {
	return setFlowAxisSpacingInState(state, 'laneSpacing', flowLaneSpacing);
}

export function setFlowCornerRadiusInState(
	state: WorkspaceState,
	flowCornerRadius: number,
): WorkspaceState {
	const cornerRadius = normalizeFlowCornerRadius(flowCornerRadius);
	const chart = getActiveChart(state);
	return chart.layout.cornerRadius === cornerRadius
		? state
		: updateActiveChartLayout(state, { cornerRadius });
}

export function setArcSpacingInState(
	state: WorkspaceState,
	arcSpacing: number,
): WorkspaceState {
	return setLayoutSpacingInState(state, arcSpacing, true);
}

export function setFlowTextNodesInState(
	state: WorkspaceState,
	value: boolean,
): WorkspaceState {
	if (
		state.mode !== 'flow' ||
		Boolean(getActiveChart(state).layout.flowTextNodes) === value
	)
		return state;
	return updateActiveChartLayout(state, { flowTextNodes: value }, true);
}

export function setFlowSimplifyEdgesInState(
	state: WorkspaceState,
	value: boolean,
): WorkspaceState {
	if (
		state.mode !== 'flow' ||
		Boolean(getActiveChart(state).layout.flowSimplifyEdges) === value
	)
		return state;
	return updateFlowLinkDisplay(state, { flowSimplifyEdges: value });
}

export function setFlowBranchFadeInState(
	state: WorkspaceState,
	value: number,
): WorkspaceState {
	if (state.mode !== 'flow') return state;
	const layout = getActiveChart(state).layout;
	const flowBranchFade = normalizeFlowBranchFade(value);
	if (
		layout.flowLayout !== 'stable-layered' ||
		(layout.flowBranchFade ?? 0) === flowBranchFade
	)
		return state;
	return updateFlowLinkDisplay(state, { flowBranchFade });
}

function updateFlowLinkDisplay(
	state: WorkspaceState,
	patch: Pick<
		MetaGraphChart['layout'],
		'flowSimplifyEdges' | 'flowBranchFade'
	>,
): WorkspaceState {
	// These chart-only display preferences have no projected state fields.
	// Re-projecting them would clone manualLayout and invalidate every style.
	return {
		...state,
		charts: state.charts.map((chart) =>
			chart.id === state.activeChartId
				? {
						...chart,
						layout: { ...chart.layout, ...patch },
					}
				: chart,
		),
	};
}

export function setFlowLayoutInState(
	state: WorkspaceState,
	value: import('@/core/types').FlowLayoutKind,
): WorkspaceState {
	if (
		state.mode !== 'flow' ||
		(getActiveChart(state).layout.flowLayout ?? 'elk') === value
	)
		return state;
	return updateActiveChartLayout(state, { flowLayout: value }, true);
}

export function setNetworkLayoutInState(
	state: WorkspaceState,
	value: import('@/core/types').NetworkLayoutKind,
): WorkspaceState {
	if (
		state.mode !== 'graph' ||
		(getActiveChart(state).layout.networkLayout ?? 'force-atlas') === value
	)
		return state;
	return updateActiveChartLayout(state, { networkLayout: value }, true);
}

export function setStableLayoutInState(
	state: WorkspaceState,
	value: boolean,
): WorkspaceState {
	if (
		state.mode !== 'graph' ||
		Boolean(getActiveChart(state).layout.stableLayout) === value
	)
		return state;
	return updateActiveChartLayout(state, { stableLayout: value }, true);
}

export function setGraphForceSettingInState(
	state: WorkspaceState,
	key: GraphForceSettingKey,
	value: number,
): WorkspaceState {
	const normalized = normalizeForceSetting(value, 1);
	const chart = getActiveChart(state);
	if (chart.layout[key] === normalized) return state;
	return applyGraphForceSettings(state, { [key]: normalized });
}

export function resetGraphForcesInState(state: WorkspaceState): WorkspaceState {
	return applyGraphForceSettings(state, DEFAULT_GRAPH_FORCE_SETTINGS);
}

function applyGraphForceSettings(
	state: WorkspaceState,
	patch: Partial<typeof DEFAULT_GRAPH_FORCE_SETTINGS>,
): WorkspaceState {
	const chart = getActiveChart(state);
	const layout = { ...chart.layout, ...patch };
	return {
		...state,
		charts: state.charts.map((item) =>
			item.id === chart.id ? { ...chart, layout } : item,
		),
		graphCenterForce: layout.centerForce ?? state.graphCenterForce,
		graphRepelForce: layout.repelForce ?? state.graphRepelForce,
		graphLinkForce: layout.linkForce ?? state.graphLinkForce,
		graphDragLinkForce: layout.dragLinkForce ?? state.graphDragLinkForce,
		graphReturnForce: layout.returnForce ?? state.graphReturnForce,
		graphLinkDistance: layout.linkDistance ?? state.graphLinkDistance,
	};
}

export function setTimelineInState(
	state: WorkspaceState,
	patch: Partial<TimelineConfig>,
): WorkspaceState {
	const timeline = normalizeTimeline({ ...state.timeline, ...patch });
	return JSON.stringify(timeline) === JSON.stringify(state.timeline)
		? state
		: setDisplayValue(state, 'timeline', timeline);
}

function setDisplayValue<Key extends ChartDisplayKey>(
	state: WorkspaceState,
	key: Key,
	value: MetaGraphChart['display'][Key],
): WorkspaceState {
	const chart = getActiveChart(state);
	if (chart.display[key] === value) return state;
	const nextChart = {
		...chart,
		display: { ...chart.display, [key]: value },
	};
	return {
		...state,
		charts: state.charts.map((item) =>
			item.id === nextChart.id ? nextChart : item,
		),
		[key]: value,
	};
}

function setLayoutSpacingInState(
	state: WorkspaceState,
	value: number,
	forceLayout: boolean,
): WorkspaceState {
	const spacing = normalizeSpacing(value);
	const chart = getActiveChart(state);
	return chart.layout.spacing === spacing
		? state
		: updateActiveChartLayout(state, { spacing }, forceLayout);
}

function setFlowAxisSpacingInState(
	state: WorkspaceState,
	key: 'layerSpacing' | 'laneSpacing',
	value: number,
): WorkspaceState {
	const spacing = normalizeSpacing(value);
	const chart = getActiveChart(state);
	return chart.layout[key] === spacing
		? state
		: updateActiveChartLayout(state, { [key]: spacing }, true);
}

function updateActiveChartLayout(
	state: WorkspaceState,
	patch: Partial<MetaGraphChart['layout']>,
	forceLayout = false,
): WorkspaceState {
	const chart = getActiveChart(state);
	return updateActiveChartState(
		state,
		{
			layout: {
				...chart.layout,
				...patch,
			},
		},
		forceLayout,
	);
}

function normalizeSpacing(value: number): number {
	return Number.isFinite(value) && value > 0 ? value : 1;
}
