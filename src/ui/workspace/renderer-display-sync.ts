import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import { getFlowShortcutEdges } from '@/layouts/flow-shortcuts';
import {
	getFlowBranchFade,
	getPlanarParallelEdgeStyle,
	isFlowSimplified,
} from '@/ui/workspace/graph-settings';
import type { WorkspaceState } from '@/core/types';
import type { WorkspaceStateChanges } from '@/ui/workspace/change-tracker';

interface ShortcutRenderer {
	readonly runtimeGraph?: RuntimeGraph;
	setFlowBranchFade?(value: number): void;
	setFlowShortcutEdges?(ids: ReadonlySet<string>): void;
}

export function syncFlowShortcutEdges(
	renderer: ShortcutRenderer | undefined,
	specs: WorkspaceState['connectionFieldSpecs'] | undefined,
): void {
	if (!renderer?.setFlowShortcutEdges || !renderer.runtimeGraph) return;
	renderer.setFlowShortcutEdges(
		specs ? getFlowShortcutEdges(renderer.runtimeGraph, specs) : new Set(),
	);
}

interface DisplayRenderer extends ShortcutRenderer {
	setParallelEdgeStyle?(value: 'straight' | 'curve'): void;
	setFadeDistance(value: number): void;
	setLabelSize(value: number): void;
	setScaleLabelsWithZoom?(value: boolean): void;
	setThreeLabelResolution?(
		value: WorkspaceState['threeLabelResolution'],
	): void;
	setLabelBold(value: boolean): void;
	setLabelItalic(value: boolean): void;
	setLabelPosition(value: WorkspaceState['labelPosition']): void;
	setLabelOffset(value: number): void;
	setLabelMaxWidth?(value: number): void;
	setLabelTheme(
		state: Pick<
			WorkspaceState,
			| 'labelLightTextColor'
			| 'labelLightBackgroundColor'
			| 'labelLightBackgroundOpacity'
			| 'labelDarkTextColor'
			| 'labelDarkBackgroundColor'
			| 'labelDarkBackgroundOpacity'
		>,
	): void;
	setLabelDensity(value: number): void;
	setForceLabels(value: boolean): void;
	setAvoidLabelOverlap?(value: boolean): void;
	setCubeFaceOpacity?(value: number): void;
	setCubeSize?(value: number): void;
	setCubeFreeCamera?(value: boolean): void;
}

export function syncRendererDisplaySettings(
	renderer: DisplayRenderer | undefined,
	state: WorkspaceState,
	changes: WorkspaceStateChanges,
): void {
	// A replacement applies its own routing style in setGraph. Keep the
	// visible chart intact while the next layout is being calculated.
	if (changes.flowBranchFadeChanged && !changes.shouldRebuild)
		renderer?.setFlowBranchFade?.(getFlowBranchFade(state));
	if (changes.flowSimplificationChanged && !changes.shouldRebuild)
		syncFlowShortcutEdges(
			renderer,
			isFlowSimplified(state) ? state.connectionFieldSpecs : undefined,
		);
	if (changes.parallelEdgeStyleChanged && !changes.shouldRebuild)
		renderer?.setParallelEdgeStyle?.(getPlanarParallelEdgeStyle(state));
	if (changes.fadeDistanceChanged) {
		renderer?.setFadeDistance(state.fadeDistance);
	}
	if (changes.labelSizeChanged) {
		renderer?.setLabelSize(state.labelSize);
	}
	if (changes.scaleLabelsWithZoomChanged) {
		renderer?.setScaleLabelsWithZoom?.(state.scaleLabelsWithZoom);
	}
	if (
		changes.threeLabelResolutionChanged &&
		renderer?.setThreeLabelResolution
	) {
		renderer.setThreeLabelResolution(state.threeLabelResolution);
	}
	if (changes.labelBoldChanged) {
		renderer?.setLabelBold(state.labelBold);
	}
	if (changes.labelItalicChanged) {
		renderer?.setLabelItalic(state.labelItalic);
	}
	if (changes.labelPositionChanged) {
		renderer?.setLabelPosition(state.labelPosition);
	}
	if (changes.labelMaxWidthChanged)
		renderer?.setLabelMaxWidth?.(state.labelMaxWidth);
	if (changes.labelOffsetChanged) {
		renderer?.setLabelOffset(state.labelOffset);
	}
	if (changes.labelThemeChanged) {
		renderer?.setLabelTheme(state);
	}
	if (changes.labelDensityChanged) {
		renderer?.setLabelDensity(state.labelDensity);
	}
	if (changes.cubeFaceOpacityChanged && renderer?.setCubeFaceOpacity) {
		renderer.setCubeFaceOpacity(state.cubeFaceOpacity);
	}
	if (changes.cubeSizeChanged && renderer?.setCubeSize) {
		renderer.setCubeSize(state.cubeSize);
	}
	if (changes.cubeFreeCameraChanged && renderer?.setCubeFreeCamera) {
		renderer.setCubeFreeCamera(state.cubeFreeCamera);
	}
	if (changes.avoidLabelOverlapChanged)
		renderer?.setAvoidLabelOverlap?.(state.avoidLabelOverlap);
	if (changes.forceLabelsChanged) {
		renderer?.setForceLabels(state.forceLabels);
	}
}
