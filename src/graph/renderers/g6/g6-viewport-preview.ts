import type { G6GraphInstance } from './g6-renderer';

/**
 * Reproject the last painted canvas during a burst of camera input. The G6
 * camera stays live (including hit coordinates and afterrender badge hooks).
 * Only the expensive main-layer paint is deferred, never a data/layout edit.
 */
export function startViewportPreview(
	graph: G6GraphInstance,
	finish: () => void,
) {
	const layer = graph.getCanvas()?.getLayer('main');
	const canvas = layer?.getContextService?.().getDomElement() as
		HTMLCanvasElement | undefined;
	const service = layer?.getRenderingService?.();
	const win = canvas?.ownerDocument?.defaultView;
	if (!canvas?.style || !win || !service?.render || canvas.style.transform)
		return;
	const [width = 0, height = 0] = graph.getCanvasCenter();
	const anchor = graph.getCanvasByViewport([width, height]);
	const zoom = graph.getZoom();
	if (!(zoom > 0 && width > 0 && height > 0)) return;
	const start = win.performance.now();
	const origin = canvas.style.transformOrigin;
	const target = canvas.parentElement ?? canvas;
	// eslint-disable-next-line @typescript-eslint/unbound-method -- Restore the original identity and invoke it with service as its receiver.
	const render = service.render;
	let timer: number | undefined;
	const defer = () => {
		win.clearTimeout(timer);
		timer = win.setTimeout(finish, 110);
	};
	// Bound the exposed strip when panning/zooming out, and periodically
	// refresh text at native resolution even during a continuous gesture.
	const update = () => {
		const [x = NaN, y = NaN] = graph.getViewportByCanvas(anchor);
		const scale = graph.getZoom() / zoom;
		if (
			!Number.isFinite(x + y + scale) ||
			win.performance.now() - start > 380 ||
			scale < 0.78 ||
			scale > 1.8 ||
			Math.abs(x - width) > width * 0.45 ||
			Math.abs(y - height) > height * 0.45
		) {
			finish();
			return false;
		}
		Object.assign(canvas.style, {
			transformOrigin: '0 0',
			transform: `matrix(${scale},0,0,${scale},${x - width * scale},${y - height * scale})`,
		});
		return true;
	};
	const paint: typeof render = (...args) => {
		if (!update()) return render.apply(service, args);
	};
	service.render = paint;
	target.addEventListener('pointerdown', finish, true);
	defer();
	return {
		defer,
		update,
		stop() {
			win.clearTimeout(timer);
			target.removeEventListener('pointerdown', finish, true);
			if (service.render === paint) service.render = render;
			Object.assign(canvas.style, {
				transform: '',
				transformOrigin: origin,
			});
		},
	};
}
