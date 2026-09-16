import type { RuntimeEdgeAttributes } from '@/graph/model/graphology-adapter';

export function isCanvasParallelEdge(
	data: RuntimeEdgeAttributes,
	extremities: readonly [string, string],
): boolean {
	if (data.flowTextBoxEdge) return true;
	if ((data.parallelCount ?? 1) < 2 || data.parallelRouteOwner === 'layout') {
		return false;
	}
	const [source, target] = extremities;
	return (data.logicalSource ?? source) !== (data.logicalTarget ?? target);
}
