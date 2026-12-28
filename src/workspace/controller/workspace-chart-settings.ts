import type {
	ArcDirection,
	ArcLabelAngle,
	FlowDirection,
	FlowEdgeStyle,
	FlowRelationRule,
	LabelPosition,
	LayoutNodeSort,
	LayoutSortDirection,
	ThreeLabelResolution,
	TimelineConfig,
	NodeBadgeSettings,
	FlowLayoutKind,
	NetworkLayoutKind,
	WorkspaceState,
} from '@/core/types';
import type { OverlayLayout } from '@/core/types/overlay';
import type { WorkspaceStore } from '@/workspace/controller/workspace-store';
import {
	setNodeBadgesInState,
	setOverlayLayoutInState,
	setArcDirectionInState,
	setArcLabelAngleInState,
	setArcSpacingInState,
	setCubeFaceOpacityInState,
	setCubeFreeCameraInState,
	setCubeSizeInState,
	setEnableForceLayoutInState,
	setFadeDistanceInState,
	setFlowDirectionInState,
	setFlowEdgeStyleInState,
	setFlowCornerRadiusInState,
	setFlowLaneSpacingInState,
	setFlowLayerSpacingInState,
	setFlowRelationRulesInState,
	setFlowSpacingInState,
	setForceLabelsInState,
	setAvoidLabelOverlapInState,
	setShowLegendInState,
	setShowMinimapInState,
	setShowTraceInState,
	setTimelineInState,
	setGraphForceSettingInState,
	setStableLayoutInState,
	setNetworkLayoutInState,
	setFlowLayoutInState,
	setFlowTextNodesInState,
	setFlowBranchFadeInState,
	setFlowSimplifyEdgesInState,
	resetGraphForcesInState,
	setGraphSpacingInState,
	setLabelBoldInState,
	setLabelItalicInState,
	setLabelDarkBackgroundColorInState,
	setLabelDarkBackgroundOpacityInState,
	setLabelDarkTextColorInState,
	setLabelDensityInState,
	setLabelLightBackgroundColorInState,
	setLabelLightBackgroundOpacityInState,
	setLabelLightTextColorInState,
	setLabelOffsetInState,
	setLabelMaxWidthInState,
	setLabelPositionInState,
	setLabelSizeInState,
	setScaleLabelsWithZoomInState,
	setThreeLabelResolutionInState,
	setLayoutNodeSortInState,
	setLayoutSortDirectionInState,
	setMergeReciprocalEdgesInState,
	setParallelEdgeStyleInState,
	type GraphForceSettingKey,
} from '@/workspace/state/chart-settings';

/** Chart settings publish state directly. They never re-run the workspace query. */
export class WorkspaceChartSettings {
	constructor(protected readonly store: WorkspaceStore) {}

	protected get state(): WorkspaceState {
		return this.store.snapshot;
	}

	setFlowEdgeStyle(flowEdgeStyle: FlowEdgeStyle): void {
		this.store.replace(setFlowEdgeStyleInState(this.state, flowEdgeStyle));
	}

	setFlowDirection(flowDirection: FlowDirection): void {
		this.store.replace(setFlowDirectionInState(this.state, flowDirection));
	}

	setFlowRelationRules(flowRelationRules: FlowRelationRule[]): void {
		this.store.replace(
			setFlowRelationRulesInState(this.state, flowRelationRules),
		);
	}

	setArcDirection(arcDirection: ArcDirection): void {
		this.store.replace(setArcDirectionInState(this.state, arcDirection));
	}

	setArcLabelAngle(arcLabelAngle: ArcLabelAngle): void {
		this.store.replace(setArcLabelAngleInState(this.state, arcLabelAngle));
	}

	setLayoutNodeSort(nodeSort: LayoutNodeSort): void {
		this.store.replace(setLayoutNodeSortInState(this.state, nodeSort));
	}

	setLayoutSortDirection(nodeSortDirection: LayoutSortDirection): void {
		this.store.replace(
			setLayoutSortDirectionInState(this.state, nodeSortDirection),
		);
	}

	setFadeDistance(fadeDistance: number): void {
		this.store.replace(setFadeDistanceInState(this.state, fadeDistance));
	}

	setLabelSize(labelSize: number): void {
		this.store.replace(setLabelSizeInState(this.state, labelSize));
	}

	setScaleLabelsWithZoom(scaleLabelsWithZoom: boolean): void {
		this.store.replace(
			setScaleLabelsWithZoomInState(this.state, scaleLabelsWithZoom),
		);
	}

	setThreeLabelResolution(resolution: ThreeLabelResolution): void {
		this.store.replace(
			setThreeLabelResolutionInState(this.state, resolution),
		);
	}

	setLabelBold(labelBold: boolean): void {
		this.store.replace(setLabelBoldInState(this.state, labelBold));
	}

	setLabelItalic(labelItalic: boolean): void {
		this.store.replace(setLabelItalicInState(this.state, labelItalic));
	}

	setLabelPosition(labelPosition: LabelPosition): void {
		this.store.replace(setLabelPositionInState(this.state, labelPosition));
	}

	setLabelMaxWidth(value: number): void {
		this.store.replace(setLabelMaxWidthInState(this.state, value));
	}

	setLabelOffset(labelOffset: number): void {
		this.store.replace(setLabelOffsetInState(this.state, labelOffset));
	}

	setLabelLightTextColor(labelLightTextColor: string): void {
		this.store.replace(
			setLabelLightTextColorInState(this.state, labelLightTextColor),
		);
	}

	setLabelLightBackgroundColor(labelLightBackgroundColor: string): void {
		this.store.replace(
			setLabelLightBackgroundColorInState(
				this.state,
				labelLightBackgroundColor,
			),
		);
	}

	setLabelLightBackgroundOpacity(value: number): void {
		this.store.replace(
			setLabelLightBackgroundOpacityInState(this.state, value),
		);
	}

	setLabelDarkTextColor(labelDarkTextColor: string): void {
		this.store.replace(
			setLabelDarkTextColorInState(this.state, labelDarkTextColor),
		);
	}

	setLabelDarkBackgroundColor(labelDarkBackgroundColor: string): void {
		this.store.replace(
			setLabelDarkBackgroundColorInState(
				this.state,
				labelDarkBackgroundColor,
			),
		);
	}

	setLabelDarkBackgroundOpacity(value: number): void {
		this.store.replace(
			setLabelDarkBackgroundOpacityInState(this.state, value),
		);
	}

	setLabelDensity(labelDensity: number): void {
		this.store.replace(setLabelDensityInState(this.state, labelDensity));
	}

	setMergeReciprocalEdges(value: boolean): void {
		this.store.replace(setMergeReciprocalEdgesInState(this.state, value));
	}

	setParallelEdgeStyle(value: 'straight' | 'curve'): void {
		this.store.replace(setParallelEdgeStyleInState(this.state, value));
	}

	setCubeFaceOpacity(cubeFaceOpacity: number): void {
		this.store.replace(
			setCubeFaceOpacityInState(this.state, cubeFaceOpacity),
		);
	}

	setCubeSize(cubeSize: number): void {
		this.store.replace(setCubeSizeInState(this.state, cubeSize));
	}

	setCubeFreeCamera(cubeFreeCamera: boolean): void {
		this.store.replace(
			setCubeFreeCameraInState(this.state, cubeFreeCamera),
		);
	}

	setAvoidLabelOverlap(value: boolean): void {
		this.store.replace(setAvoidLabelOverlapInState(this.state, value));
	}

	setForceLabels(forceLabels: boolean): void {
		this.store.replace(setForceLabelsInState(this.state, forceLabels));
	}

	setNodeBadges(value: NodeBadgeSettings): void {
		this.store.replace(setNodeBadgesInState(this.state, value));
	}

	setShowLegend(showLegend: boolean): void {
		this.store.replace(setShowLegendInState(this.state, showLegend));
	}
	setShowMinimap(value: boolean): void {
		this.store.replace(setShowMinimapInState(this.state, value));
	}
	setOverlayLayout(value: OverlayLayout): void {
		this.store.replace(setOverlayLayoutInState(this.state, value));
	}

	setShowTrace(value: boolean): void {
		this.store.replace(setShowTraceInState(this.state, value));
	}

	setTimeline(patch: Partial<TimelineConfig>): void {
		this.store.replace(setTimelineInState(this.state, patch));
	}

	setFlowTextNodes(value: boolean): void {
		this.store.replace(setFlowTextNodesInState(this.state, value));
	}

	setFlowBranchFade(value: number): void {
		this.store.replace(setFlowBranchFadeInState(this.state, value));
	}

	setFlowSimplifyEdges(value: boolean): void {
		this.store.replace(setFlowSimplifyEdgesInState(this.state, value));
	}

	setFlowLayout(value: FlowLayoutKind): void {
		this.store.replace(setFlowLayoutInState(this.state, value));
	}

	setNetworkLayout(value: NetworkLayoutKind): void {
		this.store.replace(setNetworkLayoutInState(this.state, value));
	}

	setStableLayout(value: boolean): void {
		this.store.replace(setStableLayoutInState(this.state, value));
	}

	setEnableForceLayout(enableForceLayout: boolean): void {
		this.store.replace(
			setEnableForceLayoutInState(this.state, enableForceLayout),
		);
	}

	setGraphSpacing(graphSpacing: number): void {
		this.store.replace(setGraphSpacingInState(this.state, graphSpacing));
	}

	resetGraphForces(): void {
		this.store.replace(resetGraphForcesInState(this.state));
	}

	setGraphCenterForce(centerForce: number): void {
		this.setGraphForceSetting('centerForce', centerForce);
	}

	setGraphRepelForce(repelForce: number): void {
		this.setGraphForceSetting('repelForce', repelForce);
	}

	setGraphLinkForce(linkForce: number): void {
		this.setGraphForceSetting('linkForce', linkForce);
	}

	setGraphDragLinkForce(dragLinkForce: number): void {
		this.setGraphForceSetting('dragLinkForce', dragLinkForce);
	}

	setGraphReturnForce(returnForce: number): void {
		this.setGraphForceSetting('returnForce', returnForce);
	}

	setGraphLinkDistance(linkDistance: number): void {
		this.setGraphForceSetting('linkDistance', linkDistance);
	}

	setFlowSpacing(flowSpacing: number): void {
		this.store.replace(setFlowSpacingInState(this.state, flowSpacing));
	}

	setFlowLayerSpacing(flowLayerSpacing: number): void {
		this.store.replace(
			setFlowLayerSpacingInState(this.state, flowLayerSpacing),
		);
	}

	setFlowLaneSpacing(flowLaneSpacing: number): void {
		this.store.replace(
			setFlowLaneSpacingInState(this.state, flowLaneSpacing),
		);
	}

	setFlowCornerRadius(flowCornerRadius: number): void {
		this.store.replace(
			setFlowCornerRadiusInState(this.state, flowCornerRadius),
		);
	}

	setArcSpacing(arcSpacing: number): void {
		this.store.replace(setArcSpacingInState(this.state, arcSpacing));
	}

	private setGraphForceSetting(
		key: GraphForceSettingKey,
		value: number,
	): void {
		this.store.replace(setGraphForceSettingInState(this.state, key, value));
	}
}
