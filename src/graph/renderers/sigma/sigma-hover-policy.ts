import type { EdgeDisplayData, NodeDisplayData } from 'sigma/types';
import type {
	RuntimeEdgeAttributes,
	RuntimeNodeAttributes,
} from '@/graph/model/graphology-adapter';
import type { GraphPalette } from '@/graph/styles/graph-styles';
import { withAlpha } from '@/graph/styles/graph-styles';
import { isCanvasParallelEdge } from '@/graph/renderers/sigma/sigma-parallel-edge-policy';

import {
	getPlanarNodeRadius,
	planarZoomToSizeRatio,
} from '@/graph/renderers/planar-viewport-scale';

export interface FlowShortcutState {
	ids: ReadonlySet<string>;
	hoveredNodeId?: string;
	pinnedNodeId?: string;
	selectedNodeId?: string;
	selectedEdgeId?: string;
}

export function isHiddenFlowShortcut(
	state: FlowShortcutState,
	edgeId: string,
	source: string,
	target: string,
	mergedReverse?: string,
): boolean {
	return (
		state.ids.has(edgeId) &&
		(!mergedReverse || state.ids.has(mergedReverse)) &&
		state.selectedEdgeId !== edgeId &&
		(!mergedReverse || state.selectedEdgeId !== mergedReverse) &&
		state.hoveredNodeId !== source &&
		state.hoveredNodeId !== target &&
		state.pinnedNodeId !== source &&
		state.pinnedNodeId !== target &&
		state.selectedNodeId !== source &&
		state.selectedNodeId !== target
	);
}

export interface FlowBranchFade {
	strength: number;
	weights: ReadonlyMap<string, number>;
}

export function branchOpacity(
	opacity: number,
	fade: FlowBranchFade | undefined,
	id: string | undefined,
): number {
	const weight = fade && id ? fade.weights.get(id) : undefined;
	return fade && weight ? opacity * (1 - fade.strength * weight) : opacity;
}

export interface SigmaHoverState {
	flowBranchFade?: FlowBranchFade;
	flowShortcuts?: FlowShortcutState;
	traceActive?: boolean;
	localHover?: boolean;
	activeHoverNodeId?: string;
	pinnedNodeId?: string;
	selectedNodeId?: string;
	selectedEdgeId?: string;
	hoveredEdgeId?: string;
	hoveredNeighborhood: ReadonlySet<string>;
	forceLabels: boolean;
	forceMotionActive?: boolean;
	/** Current camera ratio; converts fixed screen-pixel emphasis to data size. */
	sizeRatio?: number;
}

export interface SigmaEdgeDisplayData extends Partial<EdgeDisplayData> {
	arrowBaseSize?: number;
}

export function reduceSigmaNode(
	node: string,
	data: RuntimeNodeAttributes,
	state: SigmaHoverState,
	palette: GraphPalette,
): Partial<NodeDisplayData> & { focusLabel?: boolean } {
	const opacity = clampOpacity(data.opacity ?? 1);
	const styledColor =
		opacity === 1 ? {} : { color: withAlpha(data.color, opacity) };
	if (data.isBend) {
		return {
			...data,
			label: null,
			size: 0.01,
			highlighted: false,
			zIndex: -1,
		};
	}
	const ratio = planarZoomToSizeRatio(state.sizeRatio ?? 1);
	const size = getPlanarNodeRadius(data.size, 100 / ratio) * ratio;
	const focusLabel =
		!state.traceActive &&
		!!state.activeHoverNodeId &&
		(state.localHover !== false || !!state.pinnedNodeId);
	if (focusLabel && !state.hoveredNeighborhood.has(node)) {
		return {
			...data,
			size,
			color:
				opacity === 1
					? palette.mutedNode
					: withAlpha(palette.mutedNode, opacity * 0.18),
			label: null,
			forceLabel: false,
			zIndex: 0,
		};
	}
	if (node === state.selectedNodeId) {
		return {
			...data,
			color:
				opacity === 1
					? palette.selected
					: withAlpha(palette.selected, opacity),
			size:
				getPlanarNodeRadius(data.size, 100 / ratio, 'selected') * ratio,
			highlighted: true,
			focusLabel,
			forceLabel: true,
			zIndex: 3,
		};
	}
	if (node === state.activeHoverNodeId) {
		return {
			...data,
			...styledColor,
			size:
				getPlanarNodeRadius(data.size, 100 / ratio, 'hovered') * ratio,
			highlighted: true,
			focusLabel,
			forceLabel: true,
			zIndex: 2,
		};
	}
	return {
		...data,
		...styledColor,
		size,
		forceLabel: focusLabel || state.forceLabels,
		focusLabel,
		zIndex: 0,
	};
}

function clampOpacity(value: number): number {
	return Math.max(0, Math.min(1, value));
}

export function reduceSigmaEdge(
	data: RuntimeEdgeAttributes,
	state: Pick<
		SigmaHoverState,
		| 'flowBranchFade'
		| 'flowShortcuts'
		| 'traceActive'
		| 'activeHoverNodeId'
		| 'localHover'
		| 'pinnedNodeId'
		| 'selectedEdgeId'
		| 'hoveredEdgeId'
		| 'forceMotionActive'
		| 'sizeRatio'
	>,
	palette: GraphPalette,
	extremities: readonly [string, string],
	runtimeEdgeId?: string,
): SigmaEdgeDisplayData {
	const logicalId = data.logicalEdgeId ?? runtimeEdgeId;
	if (
		isCanvasParallelEdge(data, extremities) ||
		(state.flowShortcuts &&
			logicalId &&
			isHiddenFlowShortcut(
				state.flowShortcuts,
				logicalId,
				data.logicalSource ?? extremities[0],
				data.logicalTarget ?? extremities[1],
				data.mergedReverse,
			))
	) {
		return {
			...data,
			hidden: true,
			label: null,
			forceLabel: false,
		};
	}
	const base = Math.max(0, Math.min(1, data.opacity ?? 1));
	const opacity =
		!state.flowBranchFade ||
		state.traceActive ||
		(state.activeHoverNodeId &&
			(state.localHover !== false ||
				state.pinnedNodeId ||
				isEdgeConnectedToNode(
					data,
					extremities,
					state.activeHoverNodeId,
				))) ||
		(logicalId &&
			(logicalId === state.selectedEdgeId ||
				logicalId === state.hoveredEdgeId))
			? base
			: branchOpacity(base, state.flowBranchFade, logicalId);
	const color = withAlpha(data.color, opacity);
	if (
		state.selectedEdgeId &&
		(data.logicalEdgeId ?? runtimeEdgeId) === state.selectedEdgeId
	) {
		return {
			...data,
			color:
				opacity === 1
					? palette.selected
					: withAlpha(palette.selected, opacity),
			size: data.size + screenSizeIncrement(2, state.sizeRatio),
			arrowBaseSize: data.size,
			zIndex: 3,
		};
	}
	if (
		state.hoveredEdgeId &&
		(state.traceActive ||
			!state.pinnedNodeId ||
			isEdgeConnectedToNode(data, extremities, state.pinnedNodeId)) &&
		(data.logicalEdgeId ?? runtimeEdgeId) === state.hoveredEdgeId
	) {
		return {
			...data,
			...(opacity === 1 ? {} : { color }),
			size: data.size + screenSizeIncrement(2, state.sizeRatio),
			arrowBaseSize: data.size,
			zIndex: 2,
		};
	}
	const activeHoverNodeId = state.activeHoverNodeId;
	if (state.traceActive || !activeHoverNodeId) {
		return {
			...data,
			...(opacity === 1 ? {} : { color }),
		};
	}
	const [source, target] = extremities;
	const connected =
		source === activeHoverNodeId ||
		target === activeHoverNodeId ||
		data.logicalSource === activeHoverNodeId ||
		data.logicalTarget === activeHoverNodeId;
	if (!connected && state.localHover === false && !state.pinnedNodeId) {
		return {
			...data,
			...(opacity === 1 ? {} : { color }),
		};
	}
	return connected
		? {
				...data,
				...(opacity === 1 ? {} : { color }),
				size: data.size + screenSizeIncrement(1, state.sizeRatio),
				arrowBaseSize: data.size,
				zIndex: 2,
			}
		: {
				...data,
				color:
					opacity === 1
						? palette.mutedEdge
						: withAlpha(palette.mutedEdge, opacity * 0.12),
				size: 0.4,
				zIndex: 0,
			};
}

function screenSizeIncrement(pixels: number, cameraRatio?: number): number {
	const ratio =
		typeof cameraRatio === 'number' &&
		Number.isFinite(cameraRatio) &&
		cameraRatio > 0
			? cameraRatio
			: 1;
	return pixels * ratio;
}

function isEdgeConnectedToNode(
	data: RuntimeEdgeAttributes,
	extremities: readonly [string, string],
	nodeId?: string,
): boolean {
	if (!nodeId) return false;
	const [source, target] = extremities;
	return Boolean(
		source === nodeId ||
		target === nodeId ||
		data.logicalSource === nodeId ||
		data.logicalTarget === nodeId,
	);
}
