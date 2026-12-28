import type { RuntimeGraph } from '@/graph/model/graphology-adapter';

/** Legacy route bends aren't notes. Most layouts still need hidden notes. */
export function getLayoutNodeIds(
	graph: RuntimeGraph,
	visibleOnly = false,
): string[] {
	return graph.filterNodes(
		(_id, node) => !node.isBend && (!visibleOnly || !node.hidden),
	);
}
