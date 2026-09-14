import Graph from 'graphology';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import { describe, expect, it } from 'vitest';
import { sampleElkSpline } from '@/layouts/elk-spline';
import {
	ElkFlowLayout,
	applySplineFlowEdges,
	extractElkLayoutOrthogonalRoutes,
} from '@/layouts/elk-flow-layout';

describe('ELK spline decoding', () => {
	it.each(['LR', 'RL', 'TD', 'DT'] as const)(
		'smooths missing routes in %s without moving nodes',
		(direction) => {
			const graph = new Graph();
			graph.addNode('a', { x: 0, y: 0, size: 7 });
			graph.addNode('b', { x: 200, y: 100, size: 7 });
			graph.addDirectedEdgeWithKey('ab', 'a', 'b', { size: 1 });
			const routes = applySplineFlowEdges(
				graph as RuntimeGraph,
				new Map(),
				direction,
			);
			const route = routes.get('ab')!;
			expect(route.start).toEqual({ x: 0, y: 0 });
			expect(route.commands.at(-1)!.to).toEqual({ x: 200, y: 100 });
			expect(graph.getNodeAttributes('a')).toEqual({
				x: 0,
				y: 0,
				size: 7,
			});
			expect(graph.getNodeAttributes('b')).toEqual({
				x: 200,
				y: 100,
				size: 7,
			});
			expectSmoothTurns([
				route.start,
				...route.commands.map((command) => command.to),
			]);
		},
	);
	it.each([false, true])(
		'keeps constraint-conflicting edges smooth after a full solve (interactive: %s)',
		async (interactive) => {
			const graph = new Graph();
			for (const id of ['a', 'b', 'c', 'd'])
				graph.addNode(id, { x: 0, y: 0, size: 7 });
			for (const [id, source, target] of [
				['ab', 'a', 'b'],
				['bc', 'b', 'c'],
				['ca', 'c', 'a'],
				['ad', 'a', 'd'],
			] as const)
				graph.addDirectedEdgeWithKey(id, source, target, {
					size: 1,
					relation: 'next',
				});
			const layout = new ElkFlowLayout(
				'spline',
				'LR',
				1,
				1,
				[{ id: 'next-after', field: 'next', placement: 'after' }],
				[],
				new Map(),
				0,
				new Map(),
				new Map(),
				{ interactive },
			);
			await layout.apply(graph as RuntimeGraph);
			expect(layout.getConflictCount()).toBe(1);
			expect(layout.getOrthogonalRoutes().has('ca')).toBe(false);
			const route = layout.getEdgeRoutes().get('ca')!;
			expectSmoothTurns([
				route.start,
				...route.commands.map((command) => command.to),
			]);
		},
	);
	it('does not subdivide straight spans with repeated or uneven controls', () => {
		const points = sampleElkSpline([
			{ x: 0, y: 0 },
			{ x: 0, y: 0 },
			{ x: 0, y: 0 },
			{ x: 1000, y: 0 },
			{ x: 1000, y: 0 },
			{ x: 1900, y: 0 },
			{ x: 2000, y: 0 },
		]);
		expect(points).toEqual([
			{ x: 0, y: 0 },
			{ x: 2000, y: 0 },
		]);
	});
	it('preserves collinear overshoots and closed curves', () => {
		const overshoot = sampleElkSpline([
			{ x: 0, y: 0 },
			{ x: 300, y: 0 },
			{ x: 300, y: 0 },
			{ x: 100, y: 0 },
		]);
		expect(Math.max(...overshoot.map((p) => p.x))).toBeGreaterThan(200);
		const loop = sampleElkSpline([
			{ x: 0, y: 0 },
			{ x: 100, y: 100 },
			{ x: -100, y: 100 },
			{ x: 0, y: 0 },
		]);
		expect(loop).toContainEqual({ x: 0, y: 75 });
		expect(loop.at(-1)).toEqual(loop[0]);
	});
	it('keeps dense reference samples within the unchanged 0.25-unit tolerance', () => {
		const controls = [
			{ x: 0, y: 0 },
			{ x: 40, y: 200 },
			{ x: 180, y: -100 },
			{ x: 300, y: 60 },
		];
		const points = sampleElkSpline(controls);
		for (let step = 0; step <= 1000; step++) {
			const t = step / 1000,
				u = 1 - t;
			const p = {
				x:
					u * u * u * controls[0]!.x +
					3 * u * u * t * controls[1]!.x +
					3 * u * t * t * controls[2]!.x +
					t * t * t * controls[3]!.x,
				y:
					u * u * u * controls[0]!.y +
					3 * u * u * t * controls[1]!.y +
					3 * u * t * t * controls[2]!.y +
					t * t * t * controls[3]!.y,
			};
			let distance = Infinity;
			for (let i = 1; i < points.length; i++) {
				const a = points[i - 1]!,
					b = points[i]!,
					dx = b.x - a.x,
					dy = b.y - a.y;
				const ratio = Math.max(
					0,
					Math.min(
						1,
						((p.x - a.x) * dx + (p.y - a.y) * dy) /
							(dx * dx + dy * dy),
					),
				);
				distance = Math.min(
					distance,
					Math.hypot(p.x - a.x - ratio * dx, p.y - a.y - ratio * dy),
				);
			}
			expect(distance).toBeLessThanOrEqual(0.25);
		}
	});
	it.each(['LR', 'RL', 'TD', 'DT'] as const)(
		'runs standard ELK spline routing in %s',
		async (direction) => {
			const graph = new Graph();
			for (const id of ['a', 'b', 'c'])
				graph.addNode(id, { x: 0, y: 0, size: 7 });
			graph.addDirectedEdgeWithKey('ab', 'a', 'b', {
				size: 1,
				relation: 'next',
				hidden: false,
			});
			graph.addDirectedEdgeWithKey('bc', 'b', 'c', {
				size: 1,
				relation: 'next',
				hidden: false,
			});
			graph.addDirectedEdgeWithKey('ac', 'a', 'c', {
				size: 1,
				relation: 'next',
				hidden: false,
			});
			const layout = new ElkFlowLayout('spline', direction);
			await layout.apply(graph as RuntimeGraph);
			expect(layout.getEdgeRoutes().size).toBe(3);
			for (const route of layout.getEdgeRoutes().values()) {
				expect(route.commands.length).toBeGreaterThan(2);
			}
		},
	);
	it('completes partial trailing spans without exposing control polygons', () => {
		const points = sampleElkSpline([
			{ x: 0, y: 0 },
			{ x: 0, y: 100 },
			{ x: 100, y: 0 },
		]);
		expect(points.at(-1)).toEqual({ x: 100, y: 0 });
		expect(Math.max(...points.map((p) => p.y))).toBeLessThan(50);
	});
	it('samples cubic geometry rather than drawing its control polygon', () => {
		const controls = [
			{ x: 0, y: 0 },
			{ x: 0, y: 100 },
			{ x: 100, y: 100 },
			{ x: 100, y: 0 },
		];
		const points = sampleElkSpline(controls);
		expect(points).toContainEqual({ x: 50, y: 75 });
		expect(Math.max(...points.map((p) => p.y))).toBe(75);
		expect(points[0]).toEqual(controls[0]);
		expect(points.at(-1)).toEqual(controls.at(-1));
	});
	it('preserves repeated controls and translates nested sections after sampling', () => {
		const points = extractElkLayoutOrthogonalRoutes(
			{
				id: 'root',
				children: [
					{
						id: 'group',
						x: 20,
						y: 30,
						edges: [
							{
								id: 'e',
								sources: ['a'],
								targets: ['b'],
								container: 'group',
								sections: [
									{
										id: 's',
										startPoint: { x: 0, y: 0 },
										bendPoints: [
											{ x: 0, y: 0 },
											{ x: 0, y: 0 },
										],
										endPoint: { x: 100, y: 0 },
									},
								],
							},
						],
					},
				],
			},
			true,
		).get('e')!;
		expect(points[0]).toEqual({ x: 20, y: 30 });
		expect(points.at(-1)).toEqual({ x: 120, y: 30 });
		expect(points.every((p) => p.y === 30)).toBe(true);
	});
});

function expectSmoothTurns(points: readonly { x: number; y: number }[]): void {
	expect(points.length).toBeGreaterThan(4);
	for (let i = 1; i < points.length - 1; i++) {
		const a = points[i - 1]!,
			b = points[i]!,
			c = points[i + 1]!;
		const ux = b.x - a.x,
			uy = b.y - a.y;
		const vx = c.x - b.x,
			vy = c.y - b.y;
		// A missing-route control polygon has 90-degree turns; the sampled
		// curve must change direction gradually, in both renderer snapshots.
		expect(
			(ux * vx + uy * vy) / Math.hypot(ux, uy) / Math.hypot(vx, vy),
		).toBeGreaterThan(0.5);
	}
}
