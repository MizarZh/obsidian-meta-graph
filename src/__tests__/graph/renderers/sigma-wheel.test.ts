import { expect, it, vi } from 'vitest';
import { installSigmaWheel } from '@/graph/renderers/sigma/sigma-wheel';

function setup() {
	const canvas = Object.assign(new EventTarget(), {
		getBoundingClientRect: () => ({ left: 10, top: 20 }),
	});
	const events = new EventTarget();
	const pending = new Set<string>();
	const scheduleRender = () => pending.add('render');
	const camera = {
		enabledZooming: true,
		ratio: 1,
		isAnimated: () => false,
		getBoundedRatio: (x: number) => x,
		setState: vi.fn(({ ratio }: { ratio: number }) => {
			camera.ratio = ratio;
			scheduleRender();
		}),
	};
	const zoom = vi.fn((_: unknown, ratio: number) => ({ ratio }));
	const wheel = installSigmaWheel({
		getCanvases: () => ({ mouse: canvas }),
		getCamera: () => camera,
		getMouseCaptor: () => ({ enabled: true }),
		getViewportZoomedState: zoom,
		scheduleRender,
		on: events.addEventListener.bind(events),
		off: events.removeEventListener.bind(events),
	} as never);
	const push = (deltaY: number, clientX = 50) =>
		canvas.dispatchEvent(
			Object.assign(new Event('wheel', { cancelable: true }), {
				deltaY,
				deltaMode: 0,
				clientX,
				clientY: 60,
			}),
		);
	const draw = () => {
		expect(pending.has('render')).toBe(true);
		events.dispatchEvent(new Event('beforeRender'));
		pending.clear();
		const ratio = camera.ratio;
		events.dispatchEvent(new Event('afterRender'));
		return ratio;
	};
	return { camera, pending, zoom, wheel, push, draw, canvas };
}
it('uses the first scheduled drawing frame and combines fine input at the latest anchor', () => {
	const { push, camera, draw, zoom, pending } = setup();
	expect(push(-20)).toBe(false);
	push(-30, 70);
	expect(camera.ratio).toBe(1);
	expect(draw()).toBeCloseTo(1 / Math.sqrt(1.2));
	expect(zoom).toHaveBeenCalledWith({ x: 60, y: 40 }, camera.ratio);
	expect(camera.setState).toHaveBeenCalledTimes(1);
	expect(pending.size).toBe(0);
});
it('requests follow-up frames only until a coarse zoom settles', () => {
	const now = vi.spyOn(performance, 'now').mockReturnValue(10);
	try {
		const { push, draw, pending } = setup();
		push(-100);
		now.mockReturnValue(26);
		expect(draw()).toBeGreaterThan(1 / 1.2);
		now.mockReturnValue(110);
		expect(draw()).toBeCloseTo(1 / 1.2);
		expect(pending.size).toBe(0);
	} finally {
		now.mockRestore();
	}
});
it('drops pending zoom on drag, disabled zoom or disposal', () => {
	const { camera, canvas, push, wheel, draw, pending } = setup();
	push(10);
	canvas.dispatchEvent(new Event('pointerdown'));
	expect(draw()).toBe(1);
	push(10);
	camera.enabledZooming = false;
	expect(draw()).toBe(1);
	camera.enabledZooming = true;
	push(-100);
	wheel.dispose();
	expect(draw()).toBe(1);
	expect(push(10)).toBe(true);
	expect(pending.size).toBe(0);
});
