import type Sigma from 'sigma';
import type {
	RuntimeNodeAttributes,
	RuntimeEdgeAttributes,
} from '@/graph/model/graphology-adapter';
import { PlanarWheel } from '../planar-wheel';

export function installSigmaWheel(
	sigma: Sigma<RuntimeNodeAttributes, RuntimeEdgeAttributes>,
) {
	const canvas = sigma.getCanvases().mouse!;
	const win = canvas.ownerDocument.defaultView!;
	const camera = sigma.getCamera();
	const wheel = new PlanarWheel();
	let frame: number | undefined;
	let origin = { x: 0, y: 0 };
	const cancel = () => {
		wheel.cancel();
		if (frame !== undefined) win.cancelAnimationFrame(frame);
		frame = undefined;
	};
	const flush = (time: number) => {
		frame = undefined;
		if (!camera.enabledZooming) return cancel();
		const current = 1 / camera.ratio;
		const next = wheel.step(current, Math.max(time, performance.now()));
		if (next !== current)
			camera.setState(sigma.getViewportZoomedState(origin, 1 / next));
		if (wheel.pending) frame = win.requestAnimationFrame(flush);
	};
	const onWheel = (event: WheelEvent) => {
		if (
			!event.deltaY ||
			!camera.enabledZooming ||
			!sigma.getMouseCaptor().enabled
		)
			return;
		// Capture on Sigma's own mouse canvas before its sign-only wheel
		// handler. No node/edge readback is needed to anchor a zoom.
		event.preventDefault();
		event.stopImmediatePropagation();
		if (camera.isAnimated())
			camera.animate(camera.getState(), { duration: 0 }, () => {});
		const bounds = canvas.getBoundingClientRect();
		origin = {
			x: event.clientX - bounds.left,
			y: event.clientY - bounds.top,
		};
		wheel.push(
			event,
			1 / camera.ratio,
			1 / camera.getBoundedRatio(4),
			1 / camera.getBoundedRatio(0.25),
			performance.now(),
		);
		if (wheel.pending && frame === undefined)
			frame = win.requestAnimationFrame(flush);
	};
	canvas.addEventListener('wheel', onWheel, {
		capture: true,
		passive: false,
	});
	canvas.addEventListener('pointerdown', cancel, true);
	return {
		cancel,
		dispose() {
			cancel();
			canvas.removeEventListener('wheel', onWheel, true);
			canvas.removeEventListener('pointerdown', cancel, true);
		},
	};
}
