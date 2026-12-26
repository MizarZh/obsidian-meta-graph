import { expect, it, vi } from 'vitest';
import { startViewportPreview } from '@/graph/renderers/g6/g6-viewport-preview';
import type { G6GraphInstance } from '@/graph/renderers/g6/g6-renderer';

function fixture() {
	let clock = 0;
	const timers = new Map<number, () => void>();
	const win = {
		performance: { now: () => clock },
		clearTimeout: (id: number) => timers.delete(id),
		setTimeout: (fn: () => void) => {
			timers.set(1, fn);
			return 1;
		},
	};
	const canvas = Object.assign(new EventTarget(), {
		style: { transform: '', transformOrigin: 'center' },
		ownerDocument: { defaultView: win },
	});
	const render = vi.fn();
	const service = { render };
	const layer = {
		getContextService: () => ({ getDomElement: () => canvas }),
		getRenderingService: () => service,
	};
	let zoom = 1;
	const graph = {
		getCanvas: () => ({ getLayer: () => layer }),
		getCanvasCenter: () => [500, 300],
		getCanvasByViewport: () => [0, 0],
		getViewportByCanvas: () => [510, 320],
		getZoom: () => zoom,
	} as unknown as G6GraphInstance;
	const preview = startViewportPreview(graph, () => preview?.stop());
	zoom = 1.5;
	return {
		canvas,
		service,
		render,
		preview,
		timers,
		advance: () => (clock += 401),
	};
}
it('projects a live pan and zoom together, then restores native paint and coordinates', () => {
	const { service, canvas, render, timers, preview } = fixture();
	service.render();
	expect(canvas.style.transform).toBe('matrix(1.5,0,0,1.5,-240,-130)');
	expect(render).not.toHaveBeenCalled();
	preview?.defer();
	expect(timers.size).toBe(1);
	timers.get(1)!();
	expect(canvas.style).toEqual({ transform: '', transformOrigin: 'center' });
	expect(service.render).toBe(render);
	expect(timers.size).toBe(0);
});
it('bounds preview age and releases on pointer down', () => {
	for (const input of [true, false]) {
		const { service, canvas, render, advance, timers } = fixture();
		if (input) canvas.dispatchEvent(new Event('pointerdown'));
		else advance();
		service.render();
		expect(service.render).toBe(render);
		expect(render).toHaveBeenCalledOnce();
		expect(timers.size).toBe(0);
	}
});
