import { it, expect } from 'vitest';
import { createPolylineRoute } from '@/layouts/planar-geometry';
const points = [
	{ x: 0, y: 0 },
	{ x: 2, y: 0 },
	{ x: 2, y: 2 },
];
it('preserves arc vertex angles and the native segment convention', () => {
	const r = createPolylineRoute('e', 'a', 'b', points, true, 'vertex');
	expect(r?.label).toEqual({ position: points[1], angle: Math.PI / 2 });
	expect(r?.labelSegment).toBe(0);
	expect(r?.arrowSegment).toBe(1);
	expect(r?.arrow?.position).toEqual(points[2]);
});
it('centers labels on bundled segments and skips degenerate paths', () => {
	const route = (n: number) =>
		createPolylineRoute(
			'e',
			'a',
			'b',
			points.slice(0, n),
			false,
			'segment',
		);
	expect(route(1)).toBeUndefined();
	expect(route(2)?.arrow).toBeUndefined();
	expect(route(3)?.label).toEqual({ position: { x: 1, y: 0 }, angle: 0 });
});
