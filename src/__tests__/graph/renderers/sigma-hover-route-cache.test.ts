import { describe, expect, it, vi } from 'vitest';
import { SigmaParallelEdgeLayer } from '@/graph/renderers/sigma/sigma-parallel-edge-layer';

vi.mock('sigma', () => ({ default: class {} }));

function fixture() {
	let zoom = 1;
	const nodes = new Map([
		['a', { x: 0, y: 0, size: 7 }],
		['bend', { x: 100, y: 50, size: 0 }],
		['b', { x: 200, y: 0, size: 7 }],
	]);
	const segments = [
		{
			runtimeEdgeId: 'e2',
			source: 'bend',
			target: 'b',
			directed: true,
			attributes: { type: 'arrow', flowArrowSegment: true, color: 'red' },
		},
		{
			runtimeEdgeId: 'e1',
			source: 'a',
			target: 'bend',
			directed: true,
			attributes: { type: 'line', flowArrowSegment: false, color: 'red' },
		},
	];
	const visual = {
		kind: 'native',
		edgeId: 'e',
		source: 'a',
		target: 'b',
		segments,
	};
	const layer = Object.assign(
		Object.create(SigmaParallelEdgeLayer.prototype),
		{
			routeCache: new Map(),
			getGraph: () => ({
				hasNode: (id: string) => nodes.has(id),
				getNodeAttributes: (id: string) => nodes.get(id),
			}),
			sigma: {
				graphToViewport: ({ x, y }: { x: number; y: number }) => ({
					x: x * zoom,
					y: y * zoom,
				}),
				scaleSize: (size: number) => size * zoom,
			},
		},
	) as {
		getNativeRoute(visual: unknown): {
			route: { points: unknown[]; arrowTip: unknown };
		};
	};
	return {
		nodes,
		segments,
		visual,
		read: () => layer.getNativeRoute(visual),
		zoom: () => {
			zoom = 2;
		},
	};
}

describe('Sigma hover route cache', () => {
	it('reuses geometry for appearance-only hover updates', () => {
		const f = fixture();
		const first = f.read();
		f.segments[0]!.attributes.color = 'blue';
		expect(f.read()).toBe(first);
	});
	it('invalidates when an interior bend moves, including on a second hover', () => {
		const f = fixture();
		const first = f.read();
		f.nodes.get('bend')!.y = 80;
		const moved = f.read();
		expect(moved).not.toBe(first);
		expect(moved.route.points).toContainEqual({ x: 100, y: 80 });
		expect(f.read()).toBe(moved);
	});
	it('invalidates on zoom and endpoint size changes', () => {
		const f = fixture();
		const first = f.read();
		f.zoom();
		const zoomed = f.read();
		expect(zoomed).not.toBe(first);
		expect(zoomed.route.points).toContainEqual({ x: 200, y: 100 });
		f.nodes.get('a')!.size = 20;
		expect(f.read()).not.toBe(zoomed);
	});
	it('invalidates when the arrow moves to another segment', () => {
		const f = fixture();
		const first = f.read();
		Object.assign(f.segments[0]!.attributes, {
			type: 'line',
			flowArrowSegment: false,
		});
		Object.assign(f.segments[1]!.attributes, {
			type: 'arrow',
			flowArrowSegment: true,
		});
		const changed = f.read();
		expect(changed).not.toBe(first);
		expect(changed.route.arrowTip).toEqual({ x: 100, y: 50 });
	});
});
