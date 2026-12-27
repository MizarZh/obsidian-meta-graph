import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import type { PlanarEdgeRoute } from '@/layouts/planar-geometry';
import {
	getPlanarGraphExtent,
	type PlanarGraphExtent,
} from './planar-viewport-scale';

/**
 * Topology stays in Graphology. The scene owns immutable layout paths for
 * precisely that topology. Free and Network have no paths and keep live bounds.
 */
export interface PlanarScene {
	graph: RuntimeGraph;
	routes?: ReadonlyMap<string, PlanarEdgeRoute>;
	extent?: PlanarGraphExtent;
}

export function createPlanarScene(
	graph: RuntimeGraph,
	paths?: ReadonlyMap<string, PlanarEdgeRoute>,
): PlanarScene {
	if (!paths?.size) return { graph };
	const routes = new Map<string, PlanarEdgeRoute>();
	const { x, y } = getPlanarGraphExtent(graph);
	for (const [id, path] of paths) {
		// All current planar layouts sample curves before handing them off.
		// A stale or incomplete snapshot must fall back to the real endpoints.
		if (
			path.id !== id ||
			!graph.hasEdge(id) ||
			graph.source(id) !== path.source ||
			graph.target(id) !== path.target ||
			!path.commands.length ||
			[path.labelSegment, path.arrowSegment].some(
				(i) =>
					i !== undefined &&
					(!Number.isInteger(i) ||
						i < 0 ||
						i >= path.commands.length),
			) ||
			!Number.isFinite(path.start.x) ||
			!Number.isFinite(path.start.y) ||
			path.commands.some(
				(c) =>
					c.kind !== 'line' ||
					!Number.isFinite(c.to.x) ||
					!Number.isFinite(c.to.y),
			)
		)
			continue;
		routes.set(id, path);
		if (graph.getEdgeAttribute(id, 'styleHidden')) continue;
		for (const { to } of path.commands) {
			x[0] = Math.min(x[0], to.x);
			x[1] = Math.max(x[1], to.x);
			y[0] = Math.min(y[0], to.y);
			y[1] = Math.max(y[1], to.y);
		}
	}
	if (!routes.size) return { graph };
	return {
		graph,
		routes,
		extent: {
			x,
			y,
			center: { x: (x[0] + x[1]) / 2, y: (y[0] + y[1]) / 2 },
			normalizationRatio: Math.max(x[1] - x[0], y[1] - y[0]) || 1,
		},
	};
}
