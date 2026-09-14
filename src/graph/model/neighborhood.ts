import type {
	RuntimeGraph,
	RuntimeEdgeAttributes,
} from '@/graph/model/graphology-adapter';

export function immediateNeighborhood(
	graph: RuntimeGraph,
	nodeId: string,
): Set<string> {
	const neighbors = new Set([nodeId]);
	graph.forEachEdge(
		nodeId,
		(
			_edge,
			attributes,
			source,
			target,
			_sourceAttributes,
			_targetAttributes,
		) => {
			if (!isVisibleNeighborhoodEdge(graph, attributes, source, target))
				return;
			if (
				attributes.logicalSource === nodeId &&
				attributes.logicalTarget
			) {
				neighbors.add(attributes.logicalTarget);
			} else if (
				attributes.logicalTarget === nodeId &&
				attributes.logicalSource
			) {
				neighbors.add(attributes.logicalSource);
			} else {
				neighbors.add(source === nodeId ? target : source);
			}
		},
	);
	return neighbors;
}

/** Use logical endpoints: layout bend nodes may be hidden implementation details. */
export function isVisibleNeighborhoodEdge(
	graph: RuntimeGraph,
	attributes: RuntimeEdgeAttributes,
	source: string,
	target: string,
): boolean {
	if (attributes.hidden || attributes.styleHidden) return false;
	return [
		attributes.logicalSource ?? source,
		attributes.logicalTarget ?? target,
	].every((id) => graph.hasNode(id) && !graph.getNodeAttribute(id, 'hidden'));
}
