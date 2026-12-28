import type { LayoutGroupGeometry } from '@/layouts/group-geometry';

/** All coordinates are layout graph coordinates, before viewport normalization. */
export interface PlanarPoint {
	x: number;
	y: number;
}

/** Explicit path commands avoid renderer-specific curve interpolation. */
export type PlanarPathCommand =
	| { kind: 'line'; to: PlanarPoint }
	| { kind: 'quadratic'; control: PlanarPoint; to: PlanarPoint }
	| {
			kind: 'cubic';
			control1: PlanarPoint;
			control2: PlanarPoint;
			to: PlanarPoint;
	  };

export interface PlanarEdgeRoute {
	/** Canonical logical ID, never a generated segment ID. */
	id: string;
	source: string;
	target: string;
	start: PlanarPoint;
	commands: readonly PlanarPathCommand[];
	/** Layout-owned routes already include parallel lane offsets. */
	parallelRouteOwner: 'layout' | 'renderer';
	/** Zero-based segment indices in the sampled polyline for native drawing. */
	arrowSegment?: number;
	labelSegment?: number;
	/** Base path, before the Canvas layer applies screen-space lane separation. */
	parallelPath?: {
		points: readonly PlanarPoint[];
		kind: import('@/graph/model/graphology-adapter').FlowRouteKind;
		direction: import('@/core/types').FlowDirection;
	};
	/** Explicit placements allow arrows and labels inside a route; angles are radians. */
	arrow?: { position: PlanarPoint; angle: number };
	label?: { position: PlanarPoint; angle: number };
}

/** Geometry only; colors, visibility and selection remain runtime style state. */
export interface PlanarLayoutGeometry {
	/** Optional during migration; absence means use existing runtime routes. */
	edgeRoutes?: ReadonlyMap<string, PlanarEdgeRoute>;
	groupGeometries: LayoutGroupGeometry[];
}

/** Arc labels follow the middle vertex, bundled labels bisect the middle segment. */
export function createPolylineRoute(
	id: string,
	source: string,
	target: string,
	points: readonly PlanarPoint[],
	directed: boolean,
	anchor: 'vertex' | 'segment',
): PlanarEdgeRoute | undefined {
	if (points.length < 2) return;
	const labelSegment = Math.floor((points.length - 2) / 2);
	const index =
		anchor === 'vertex'
			? Math.floor((points.length - 1) / 2)
			: labelSegment;
	const a = points[index]!,
		b = points[index + 1]!;
	const end = points.at(-1)!,
		previous = points.at(-2)!;
	return {
		id,
		source,
		target,
		start: points[0]!,
		commands: points.slice(1).map((to) => ({ kind: 'line', to })),
		parallelRouteOwner: 'layout',
		arrow: directed
			? {
					position: end,
					angle: Math.atan2(end.y - previous.y, end.x - previous.x),
				}
			: undefined,
		label: {
			position:
				anchor === 'vertex'
					? a
					: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
			angle: Math.atan2(b.y - a.y, b.x - a.x),
		},
		labelSegment,
		arrowSegment: directed ? points.length - 2 : undefined,
	};
}
