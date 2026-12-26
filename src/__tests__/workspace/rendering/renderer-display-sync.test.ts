import { describe, expect, it, vi } from 'vitest';
import { syncRendererDisplaySettings } from '@/ui/workspace/renderer-display-sync';
import {
	analyzeWorkspaceStateChanges,
	type WorkspaceStateChanges,
} from '@/ui/workspace/change-tracker';
import { createWorkspaceState } from '@/workspace/state/workspace-state';

describe('renderer display sync', () => {
	it('avoids painting the outgoing chart when a new graph will supply its routing style', () => {
		const renderer = { ...createRenderer(), setParallelEdgeStyle: vi.fn() };
		const network = {
			...createWorkspaceState(200),
			mode: 'graph' as const,
			parallelEdgeStyle: 'curve' as const,
		};
		const flow = { ...network, mode: 'flow' as const };
		const toFlow = analyzeWorkspaceStateChanges(flow, network, {});
		const toNetwork = analyzeWorkspaceStateChanges(network, flow, {});
		expect(toFlow.parallelEdgeStyleChanged).toBe(true);
		expect(toNetwork.parallelEdgeStyleChanged).toBe(true);
		syncRendererDisplaySettings(renderer, flow, toFlow);
		syncRendererDisplaySettings(renderer, network, toNetwork);
		expect(renderer.setParallelEdgeStyle).not.toHaveBeenCalled();
	});

	it('still redraws parallel edges immediately for style-only edits', () => {
		const renderer = { ...createRenderer(), setParallelEdgeStyle: vi.fn() };
		const network = {
			...createWorkspaceState(200),
			mode: 'graph' as const,
		};
		for (const style of ['straight', 'curve'] as const) {
			syncRendererDisplaySettings(
				renderer,
				{ ...network, parallelEdgeStyle: style },
				{ ...noChanges(), parallelEdgeStyleChanged: true },
			);
		}
		expect(renderer.setParallelEdgeStyle.mock.calls).toEqual([
			['straight'],
			['curve'],
		]);
	});

	it('applies changed display settings to renderer', () => {
		const renderer = createRenderer();
		const state = {
			...createWorkspaceState(200),
			fadeDistance: 2,
			labelSize: 18,
			avoidLabelOverlap: false,
			scaleLabelsWithZoom: true,
			threeLabelResolution: 'high' as const,
			labelItalic: true,
		};

		syncRendererDisplaySettings(renderer, state, {
			...noChanges(),
			fadeDistanceChanged: true,
			labelSizeChanged: true,
			avoidLabelOverlapChanged: true,
			scaleLabelsWithZoomChanged: true,
			threeLabelResolutionChanged: true,
			labelItalicChanged: true,
		});

		expect(renderer.setAvoidLabelOverlap).toHaveBeenCalledWith(false);
		expect(renderer.setFadeDistance).toHaveBeenCalledWith(2);
		expect(renderer.setLabelSize).toHaveBeenCalledWith(18);
		expect(renderer.setScaleLabelsWithZoom).toHaveBeenCalledWith(true);
		expect(renderer.setThreeLabelResolution).toHaveBeenCalledWith('high');
		expect(renderer.setLabelItalic).toHaveBeenCalledWith(true);
		expect(renderer.setLabelPosition).not.toHaveBeenCalled();
	});
});

function createRenderer() {
	return {
		setFadeDistance: vi.fn(),
		setLabelSize: vi.fn(),
		setScaleLabelsWithZoom: vi.fn(),
		setThreeLabelResolution: vi.fn(),
		setLabelBold: vi.fn(),
		setLabelItalic: vi.fn(),
		setLabelPosition: vi.fn(),
		setLabelOffset: vi.fn(),
		setLabelTheme: vi.fn(),
		setLabelDensity: vi.fn(),
		setCubeFaceOpacity: vi.fn(),
		setCubeSize: vi.fn(),
		setCubeFreeCamera: vi.fn(),
		setForceLabels: vi.fn(),
		setAvoidLabelOverlap: vi.fn(),
	};
}

function noChanges(): WorkspaceStateChanges {
	return {
		groupingChanged: false,
		manualLayoutChanged: false,
		fadeDistanceChanged: false,
		labelSizeChanged: false,
		scaleLabelsWithZoomChanged: false,
		threeLabelResolutionChanged: false,
		labelBoldChanged: false,
		labelItalicChanged: false,
		labelPositionChanged: false,
		labelOffsetChanged: false,
		labelThemeChanged: false,
		labelDensityChanged: false,
		cubeFaceOpacityChanged: false,
		cubeSizeChanged: false,
		cubeFreeCameraChanged: false,
		forceLabelsChanged: false,
		avoidLabelOverlapChanged: false,
		graphForceSettingsChanged: false,
		forceLayoutChanged: false,
		styleRulesChanged: false,
		graphVisibilityChanged: false,
		shouldRebuild: false,
		fitAfterRender: false,
		forceLayout: false,
	};
}
