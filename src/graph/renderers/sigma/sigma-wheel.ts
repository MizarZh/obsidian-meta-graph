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
	const camera = sigma.getCamera();
	const wheel = new PlanarWheel();
	let origin = { x: 0, y: 0 };
	const cancel = () => wheel.cancel();
	// Sigma 3 keeps the scheduled frame alive through beforeRender.
	// Apply the accumulated delta here, before size/label preparation, so
	// the camera update and its drawing share one frame.
	const flush = () => {
		if (!wheel.pending) return;
		if (!camera.enabledZooming || !sigma.getMouseCaptor().enabled)
			return cancel();
		const current = 1 / camera.ratio;
		const next = wheel.step(current, performance.now());
		if (next !== current)
			camera.setState(sigma.getViewportZoomedState(origin, 1 / next));
	};
	const schedule = () => {
		if (wheel.pending) sigma.scheduleRender();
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
		schedule();
	};
	// Only request the next easing step once Sigma has consumed this frame.
	sigma.on('beforeRender', flush);
	sigma.on('afterRender', schedule);
	canvas.addEventListener('wheel', onWheel, {
		capture: true,
		passive: false,
	});
	canvas.addEventListener('pointerdown', cancel, { capture: true });
	return {
		cancel,
		dispose() {
			cancel();
			sigma.off('beforeRender', flush);
			sigma.off('afterRender', schedule);
			canvas.removeEventListener('wheel', onWheel, { capture: true });
			canvas.removeEventListener('pointerdown', cancel, {
				capture: true,
			});
		},
	};
}
