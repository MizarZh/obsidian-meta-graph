import { describe, expect, it, vi } from 'vitest';
import {
	HoverGrid,
	installHoverPicking,
} from '@/graph/renderers/sigma/sigma-hover-picking';
import type { MouseCoords } from 'sigma/types';
// eslint-disable-next-line import/no-nodejs-modules -- Vitest-only Sigma captor fixture.
import { EventEmitter } from 'node:events';

function fixture(nativePixels = false) {
	const mouse = new EventEmitter(),
		camera = Object.assign(new EventEmitter(), {
			ratio: 1,
			angle: 0,
			isAnimated: () => false,
		});
	const nodes = new Map([
		['a', { x: 50, y: 50, size: 8, type: 'circle', hidden: false }],
	]);
	const getNodeAtPosition = vi.fn(() => null);
	const getEdgeAtPoint = vi.fn(() => null);
	let callback: FrameRequestCallback | undefined;
	const requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
		callback = cb;
		return 9;
	});
	const win = {
		requestAnimationFrame,
		cancelAnimationFrame: () => {
			callback = undefined;
		},
	};
	const sigma = Object.assign(new EventEmitter(), {
		getDimensions: () => ({ width: 500, height: 300 }),
		getCanvases: () =>
			nativePixels ? { nodes: { width: 500, height: 300 } } : {},
		getMouseCaptor: () => mouse,
		getCamera: () => camera,
		getContainer: () => ({ ownerDocument: { defaultView: win } }),
		getNodeAtPosition,
		getEdgeAtPoint,
		getGraph: () => ({
			forEachNode: (fn: (id: string, data: unknown) => void) =>
				nodes.forEach((v, id) => fn(id, v)),
			forEachEdge: () => {},
		}),
		getNodeDisplayData: (id: string) => nodes.get(id),
		scaleSize: (size: number) => size,
		framedGraphToViewport: (p: unknown) => p,
	});
	return {
		sigma: sigma as unknown as ConstructorParameters<typeof HoverGrid>[0],
		nodes,
		mouse,
		camera,
		getNodeAtPosition,
		getEdgeAtPoint,
		requestAnimationFrame,
		frame: () => callback?.(1),
	};
}
describe('hover picking', () => {
	it('samples the half-resolution pixel center only at matching native dimensions', () => {
		const { sigma } = fixture(true);
		const grid = new HoverGrid(sigma);
		expect(grid.node({ x: 57, y: 50 })).toBe('a');
		expect(grid.node({ x: 58, y: 50 })).toBeNull();
		expect(grid.node({ x: 50, y: 42 })).toBeNull();
		expect(grid.node({ x: 50, y: 58 })).toBe('a');
	});
	it('uses the retained picking ratio after switching displays', () => {
		const { sigma } = fixture(true);
		Object.assign(sigma, { pixelRatio: 1, pickingDownSizingRatio: 2.5 });
		const grid = new HoverGrid(sigma);
		expect(grid.node({ x: 57.6, y: 50 })).toBeNull();
		expect(grid.node({ x: 57.4, y: 50 })).toBe('a');
	});
	it('matches bottom-up GL rounding at a fractional DPR boundary', () => {
		const { sigma, nodes } = fixture(true);
		Object.assign(sigma, {
			pixelRatio: 1.0000000149011612,
			pickingDownSizingRatio: 2.5,
		});
		nodes.get('a')!.y = 47;
		const grid = new HoverGrid(sigma);
		expect(grid.node({ x: 50, y: 55 })).toBeNull();
		expect(grid.node({ x: 50, y: 54.9 })).toBe('a');
	});
	it('uses the truncated viewport and bottom-up sample on odd dimensions', () => {
		const { sigma } = fixture();
		Object.assign(sigma, {
			getDimensions: () => ({ width: 501, height: 301 }),
			getCanvases: () => ({ nodes: { width: 501, height: 301 } }),
		});
		const grid = new HoverGrid(sigma);
		expect(grid.node({ x: 50, y: 42 })).toBeNull();
		expect(grid.node({ x: 50, y: 43 })).toBeNull();
		expect(grid.node({ x: 50, y: 44 })).toBe('a');
		expect(grid.node({ x: 58, y: 50 })).toBeNull();
	});
	it('accepts only unambiguous circle interiors and delegates boundaries, overlap and shapes', () => {
		const { sigma, nodes } = fixture();
		const grid = new HoverGrid(sigma);
		expect(grid.node({ x: 50, y: 50 })).toBe('a');
		expect(grid.node({ x: 57, y: 50 })).toBeUndefined();
		expect(grid.node({ x: 80, y: 50 })).toBeNull();
		expect(grid.outside(1, 1)).toBe(true);
		nodes.set('b', { ...nodes.get('a')! });
		expect(new HoverGrid(sigma).node({ x: 50, y: 50 })).toBeUndefined();
		nodes.get('b')!.hidden = true;
		expect(new HoverGrid(sigma).node({ x: 50, y: 50 })).toBe('a');
		nodes.get('a')!.type = 'square';
		expect(grid.node({ x: 50, y: 50 })).toBeUndefined();
	});
	it('does not reject an outer routed segment or treat its chord as a painted edge', () => {
		const { sigma, nodes } = fixture();
		nodes.set('b', { ...nodes.get('a')!, x: 350, y: 50 });
		const graph = sigma.getGraph();
		Object.assign(graph, {
			forEachEdge: (fn: (...args: unknown[]) => void) =>
				fn('ab', { type: 'arrow', size: 1 }, 'a', 'b'),
		});
		Object.assign(sigma, {
			getGraph: () => graph,
			graphToViewport: (p: unknown) => p,
		});
		const grid = new HoverGrid(
			sigma,
			new Map([
				[
					'ab',
					{
						id: 'ab',
						source: 'a',
						target: 'b',
						start: { x: 50, y: 50 },
						parallelRouteOwner: 'layout' as const,
						commands: [
							{ kind: 'line' as const, to: { x: 50, y: 230 } },
							{ kind: 'line' as const, to: { x: 350, y: 230 } },
							{ kind: 'line' as const, to: { x: 350, y: 50 } },
						],
					},
				],
			]),
		);
		expect(grid.outside(200, 230)).toBe(false);
		expect(grid.outside(200, 50)).toBe(true);
		expect(grid.outside(200, 290)).toBe(true);
	});
	it('skips empty space between disjoint edges and preserves native arrow hits', () => {
		const { sigma, nodes } = fixture();
		for (const [id, x, y] of [
			['b', 60, 50],
			['c', 300, 200],
			['d', 310, 200],
		] as const)
			nodes.set(id, { ...nodes.get('a')!, x, y });
		const graph = sigma.getGraph();
		Object.assign(graph, {
			forEachEdge: (fn: (...args: unknown[]) => void) => {
				fn('ab', { type: 'arrow', size: 2, arrowSize: 2 }, 'a', 'b');
				fn('cd', { type: 'line', size: 1 }, 'c', 'd');
			},
		});
		Object.assign(sigma, { getGraph: () => graph });
		const grid = new HoverGrid(sigma);
		expect(grid.outside(150, 130)).toBe(true);
		expect(grid.outside(36, 50)).toBe(false);
		expect(grid.outside(305, 201)).toBe(false);
	});
	it('rejects empty corners of a diagonal edge envelope but keeps its stroke and arrow', () => {
		const { sigma, nodes } = fixture(true);
		nodes.set('b', { ...nodes.get('a')!, x: 250, y: 250 });
		const graph = sigma.getGraph();
		Object.assign(graph, {
			forEachEdge: (fn: (...args: unknown[]) => void) =>
				fn(
					'ab',
					{ type: 'chevron-arrow', size: 3, arrowSize: 2 },
					'a',
					'b',
				),
		});
		Object.assign(sigma, { getGraph: () => graph });
		const grid = new HoverGrid(sigma);
		expect(grid.outside(55, 220)).toBe(true);
		expect(grid.outside(109, 111)).toBe(false);
		expect(grid.outside(239, 229)).toBe(false);
	});
	it('reuses the rendered grid during pan and samples pixels before undoing translation', () => {
		const { sigma, mouse, camera, frame, getNodeAtPosition } =
			fixture(true);
		let dx = 0;
		const project = vi.fn(({ x, y }: { x: number; y: number }) => ({
			x: x + dx,
			y,
		}));
		Object.assign(sigma, { framedGraphToViewport: project });
		const picks = sigma as unknown as {
			getNodeAtPosition: (p: MouseCoords) => string | null;
		};
		const hits: (string | null)[] = [];
		mouse.on('mousemove', (e: MouseCoords) =>
			hits.push(picks.getNodeAtPosition(e)),
		);
		const dispose = installHoverPicking(sigma, () => false);
		mouse.emit('mousemove', { x: 50, y: 50 });
		frame();
		project.mockClear();
		Object.assign(mouse, { isMouseDown: true });
		camera.emit('updated');
		dx = 101;
		(sigma as unknown as EventEmitter).emit('afterRender');
		mouse.emit('mousemove', { x: 156, y: 50 });
		frame();
		mouse.emit('mousemove', { x: 50, y: 50 });
		frame();
		expect(hits).toEqual(['a', 'a', null]);
		expect(project).toHaveBeenCalledOnce();
		expect(getNodeAtPosition).not.toHaveBeenCalled();
		dispose();
	});
	it('coalesces moves, invalidates positions and restores native picking on leave/dispose', () => {
		const {
			sigma,
			mouse,
			camera,
			nodes,
			getNodeAtPosition,
			getEdgeAtPoint,
			requestAnimationFrame,
			frame,
		} = fixture();
		const picks = sigma as unknown as {
			getNodeAtPosition: (p: MouseCoords) => string | null;
			getEdgeAtPoint: (x: number, y: number) => string | null;
		};
		const result: (string | null)[] = [];
		const native = (e: MouseCoords) => {
			result.push(picks.getNodeAtPosition(e));
			picks.getNodeAtPosition(e);
			picks.getEdgeAtPoint(e.x, e.y);
		};
		mouse.on('mousemove', native);
		const dispose = installHoverPicking(sigma, () => false);
		mouse.emit('mousemove', { x: 50, y: 50 });
		mouse.emit('mousemove', { x: 1, y: 1 });
		frame();
		expect(requestAnimationFrame).toHaveBeenCalledOnce();
		expect(result).toEqual([null]);
		expect(getNodeAtPosition).not.toHaveBeenCalled();
		expect(getEdgeAtPoint).not.toHaveBeenCalled();
		mouse.emit('mousemove', { x: 57, y: 50 });
		frame();
		expect(getNodeAtPosition).toHaveBeenCalledOnce();
		nodes.get('a')!.x = 150;
		camera.ratio = 2;
		camera.emit('updated');
		(sigma as unknown as EventEmitter).emit('afterRender');
		mouse.emit('mousemove', { x: 150, y: 50 });
		frame();
		expect(result.at(-1)).toBe('a');
		mouse.emit('mousemove', { x: 50, y: 50 });
		mouse.emit('mouseleave');
		frame();
		expect(result).toHaveLength(3);
		expect(picks.getNodeAtPosition).toBe(getNodeAtPosition);
		dispose();
		expect(mouse.listeners('mousemove')).toEqual([native]);
	});
});
