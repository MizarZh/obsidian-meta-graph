import {
	normalizeFlowBranchFade,
	normalizeFlowLayoutKind,
	supportsPlanarRenderer,
} from '@/core/types';
import type { MetaGraphChart, ViewMode } from '@/core/types';
import { cloneSerializable } from '@/workspace/state/persistence';
import { isRecord } from '@/workspace/meta-graph/utils';
import type { WorkspacePersistenceContext } from '@/workspace/meta-graph-v2/types';

const META_GRAPH_EXTENSION_KEY = 'meta-graph';

export function readChartExtensions(extensions: unknown, type: ViewMode) {
	const raw = isRecord(extensions)
		? extensions[META_GRAPH_EXTENSION_KEY]
		: undefined;
	const namespace = isRecord(raw) ? raw : {};
	return {
		renderer: namespace.renderer === 'g6' ? 'g6' : 'sigma',
		layout: {
			flowTextNodes: type === 'flow' && namespace.flowTextNodes === true,
			flowSimplifyEdges:
				type === 'flow' && namespace.flowSimplifyEdges === true,
			flowBranchFade:
				type === 'flow'
					? normalizeFlowBranchFade(namespace.flowBranchFade)
					: 0,
			flowLayout:
				type === 'flow'
					? normalizeFlowLayoutKind(namespace.flowLayout)
					: undefined,
			networkLayout:
				type === 'graph'
					? namespace.networkLayout === 'multilevel-stress'
						? 'multilevel-stress'
						: 'force-atlas'
					: undefined,
			stableLayout: type === 'graph' && namespace.stableLayout === true,
		},
		display: {
			mergeReciprocalEdges: namespace.mergeReciprocalEdges === true,
			parallelEdgeStyle: namespace.parallelEdgeStyle,
		},
	} as const;
}

// Only replace settings owned by Meta Graph. Preserve unknown keys and other plugins' extensions.
export function chartExtensionsToV2(
	chart: MetaGraphChart,
	context: WorkspacePersistenceContext,
): Record<string, unknown> | undefined {
	const extensions = cloneSerializable(
		context.chartExtensions?.[chart.id] ?? {},
	);
	const namespace = isRecord(extensions[META_GRAPH_EXTENSION_KEY])
		? cloneSerializable(extensions[META_GRAPH_EXTENSION_KEY])
		: {};
	delete namespace.flowTextNodes;
	if (chart.type === 'flow' && chart.layout.flowTextNodes === true)
		namespace.flowTextNodes = true;
	delete namespace.flowSimplifyEdges;
	if (chart.type === 'flow' && chart.layout.flowSimplifyEdges === true)
		namespace.flowSimplifyEdges = true;
	delete namespace.flowBranchFade;
	const fade = normalizeFlowBranchFade(chart.layout.flowBranchFade);
	if (chart.type === 'flow' && fade) namespace.flowBranchFade = fade;
	delete namespace.flowLayout;
	const flowLayout = normalizeFlowLayoutKind(chart.layout.flowLayout);
	if (chart.type === 'flow' && flowLayout !== 'elk')
		namespace.flowLayout = flowLayout;
	delete namespace.networkLayout;
	if (
		chart.type === 'graph' &&
		chart.layout.networkLayout === 'multilevel-stress'
	)
		namespace.networkLayout = 'multilevel-stress';
	delete namespace.stableLayout;
	if (chart.type === 'graph' && chart.layout.stableLayout)
		namespace.stableLayout = true;
	delete namespace.renderer;
	if (
		(chart.type === 'graph' || chart.type === 'free') &&
		chart.display.mergeReciprocalEdges
	)
		namespace.mergeReciprocalEdges = true;
	else delete namespace.mergeReciprocalEdges;
	const parallelStyle = chart.display.parallelEdgeStyle;
	if (chart.type === 'graph' && parallelStyle === 'straight')
		namespace.parallelEdgeStyle = 'straight';
	else if (
		parallelStyle === 'curve' &&
		(chart.type !== 'graph' || namespace.parallelEdgeStyle === 'curve')
	)
		namespace.parallelEdgeStyle = 'curve';
	else delete namespace.parallelEdgeStyle;
	if (supportsPlanarRenderer(chart.type) && chart.renderer === 'g6') {
		namespace.renderer = 'g6';
	}
	if (Object.keys(namespace).length > 0) {
		extensions[META_GRAPH_EXTENSION_KEY] = namespace;
	} else {
		delete extensions[META_GRAPH_EXTENSION_KEY];
	}
	return Object.keys(extensions).length > 0 ? extensions : undefined;
}
