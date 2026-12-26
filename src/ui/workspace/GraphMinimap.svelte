<script lang="ts">
	import { MinimapLayer } from './minimap-layer';
	import { onMount } from 'svelte';
	import type { GraphRenderer } from '@/graph/renderers/renderer-capabilities';
	import { isPlanarRenderer } from '@/graph/renderers/renderer-instance';
	import ObsidianButton from '@/ui/obsidian/ObsidianButton.svelte';
	import {
		createMinimapTransform,
		minimapWheelZoom,
	} from './minimap-geometry';
	let {
		embedded = false,
		readRenderer,
		readCanvas,
	}: {
		embedded?: boolean;
		readRenderer: () => GraphRenderer | undefined;
		readCanvas: () => HTMLElement | undefined;
	} = $props();
	let map: HTMLCanvasElement;
	let open = $state(true);
	let transform: ReturnType<typeof createMinimapTransform>;
	let viewport: Array<{ x: number; y: number }> = [];
	let drag:
		| {
				id: number;
				renderer: GraphRenderer | undefined;
				invert: (p: { x: number; y: number }) => {
					x: number;
					y: number;
				};
				dx: number;
				dy: number;
		  }
		| undefined;
	let redraw = () => {};
	let panFrame: number | undefined;
	let pending: { x: number; y: number } | undefined;
	let pendingRenderer: GraphRenderer | undefined;
	let drawnRenderer: GraphRenderer | undefined;
	let width = 180,
		height = 120;
	onMount(() => {
		const win = map.ownerDocument.defaultView!;
		const layer = new MinimapLayer(
			map.ownerDocument.createElement('canvas'),
		);
		let lastAccent = '';
		let host: HTMLElement | undefined;
		let viewportWidth = 0,
			viewportHeight = 0;
		const observer = new ResizeObserver((entries) => {
			viewportWidth = entries[0]?.contentRect.width ?? 0;
			viewportHeight = entries[0]?.contentRect.height ?? 0;
		});
		const draw = () => {
			if (!open || map.ownerDocument.hidden) return;
			const rect = map.getBoundingClientRect();
			if (rect.width <= 0 || rect.height <= 0) return;
			if (rect.width !== width || rect.height !== height) {
				// A drag's inverse transform belongs to the previous map size.
				if (drag && map.hasPointerCapture(drag.id))
					map.releasePointerCapture(drag.id);
				drag = undefined;
				if (panFrame !== undefined) win.cancelAnimationFrame(panFrame);
				panFrame = undefined;
				width = rect.width;
				height = rect.height;
			}
			const nextHost = readCanvas();
			if (nextHost !== host) {
				observer.disconnect();
				host = nextHost;
				if (host) observer.observe(host);
			}
			const renderer = readRenderer();
			const context = map.getContext('2d');
			if (!context) return;
			const ratio = Math.min(win.devicePixelRatio || 1, 2);
			const pixelWidth = Math.round(width * ratio),
				pixelHeight = Math.round(height * ratio);
			if (map.width !== pixelWidth || map.height !== pixelHeight) {
				map.width = pixelWidth;
				map.height = pixelHeight;
			}
			context.setTransform(
				pixelWidth / width,
				0,
				0,
				pixelHeight / height,
				0,
				0,
			);
			const clear = () => {
				context.clearRect(0, 0, width, height);
				transform = undefined;
				viewport = [];
				drawnRenderer = undefined;
			};
			if (!renderer || !isPlanarRenderer(renderer)) {
				layer.dispose();
				if (drawnRenderer) clear();
				return;
			}
			if (!viewportWidth || !viewportHeight) {
				if (drawnRenderer) clear();
				return;
			}
			const graph = renderer.runtimeGraph;
			const css = win.getComputedStyle(map);
			const accent =
				css.getPropertyValue('--interactive-accent').trim() ||
				'#8060ee';
			const changed = layer.update(
				graph,
				width,
				height,
				pixelWidth,
				pixelHeight,
				css.getPropertyValue('--text-muted').trim() || '#888',
			);
			const project = layer.project;
			if (!project) {
				if (changed || transform) clear();
				return;
			}
			const corners = [
				{ x: 0, y: 0 },
				{ x: viewportWidth, y: 0 },
				{ x: viewportWidth, y: viewportHeight },
				{ x: 0, y: viewportHeight },
			].map((p) => project(renderer.viewportToGraphPosition(p)));
			if (
				corners.some(
					(p) => !Number.isFinite(p.x) || !Number.isFinite(p.y),
				)
			) {
				clear();
				return;
			}
			if (
				!changed &&
				renderer === drawnRenderer &&
				accent === lastAccent &&
				corners.every(
					(p, i) => p.x === viewport[i]?.x && p.y === viewport[i]?.y,
				)
			)
				return;
			clear();
			transform = project;
			drawnRenderer = renderer;
			lastAccent = accent;
			context.drawImage(layer.canvas, 0, 0, width, height);
			context.strokeStyle = accent;
			context.fillStyle = context.strokeStyle;
			context.lineWidth = 1.5;
			context.beginPath();
			corners.forEach((p, i) =>
				i ? context.lineTo(p.x, p.y) : context.moveTo(p.x, p.y),
			);
			context.closePath();
			context.globalAlpha = 0.1;
			context.fill();
			context.globalAlpha = 1;
			context.stroke();
			viewport = corners;
		};
		const mapResize = new ResizeObserver(draw);
		mapResize.observe(map);
		redraw = draw;
		draw();
		const timer = win.setInterval(draw, 200);
		let zoomFrame: number | undefined;
		let zoomRenderer: GraphRenderer | undefined;
		let zoomLevel: number | undefined;
		let zoomAnchor: { x: number; y: number } | undefined;
		const wheel = (event: WheelEvent) => {
			event.preventDefault();
			event.stopPropagation();
			const renderer = readRenderer();
			if (!open || !transform || !renderer || !isPlanarRenderer(renderer))
				return;
			const rect = map.getBoundingClientRect();
			zoomAnchor = transform.invert({
				x: ((event.clientX - rect.left) * width) / rect.width,
				y: ((event.clientY - rect.top) * height) / rect.height,
			});
			if (renderer !== zoomRenderer) zoomLevel = undefined;
			zoomRenderer = renderer;
			zoomLevel = minimapWheelZoom(
				zoomLevel ?? renderer.getZoomLevel(),
				event.deltaY,
				event.deltaMode,
			);
			if (zoomFrame !== undefined) return;
			zoomFrame = win.requestAnimationFrame(() => {
				zoomFrame = undefined;
				if (
					readRenderer() === zoomRenderer &&
					zoomRenderer &&
					isPlanarRenderer(zoomRenderer) &&
					zoomLevel !== undefined
				) {
					zoomRenderer.setZoomLevel(zoomLevel, zoomAnchor);
					draw();
				}
				zoomLevel = undefined;
			});
		};
		map.addEventListener('wheel', wheel, { passive: false });
		return () => {
			win.clearInterval(timer);
			layer.dispose();
			map.removeEventListener('wheel', wheel);
			if (zoomFrame !== undefined) win.cancelAnimationFrame(zoomFrame);
			if (panFrame !== undefined) win.cancelAnimationFrame(panFrame);
			drag = undefined;
			redraw = () => {};
			observer.disconnect();
			mapResize.disconnect();
		};
	});
	function pan(position: { x: number; y: number }) {
		pending = position;
		pendingRenderer = drawnRenderer;
		if (panFrame !== undefined) return;
		panFrame = map.ownerDocument.defaultView!.requestAnimationFrame(() => {
			panFrame = undefined;
			const renderer = readRenderer();
			if (
				!renderer ||
				renderer !== pendingRenderer ||
				!isPlanarRenderer(renderer)
			)
				return;
			if (pending) renderer.centerViewport(pending);
			redraw();
		});
	}
	function pointer(event: PointerEvent) {
		const rect = map.getBoundingClientRect();
		return {
			x: ((event.clientX - rect.left) * width) / rect.width,
			y: ((event.clientY - rect.top) * height) / rect.height,
		};
	}
	function start(event: PointerEvent) {
		if (event.button !== 0 || !transform || viewport.length !== 4) return;
		event.preventDefault();
		map.focus();
		const p = pointer(event);
		// Convex footprint test also handles rotated cameras.
		const cross = viewport.map((a, i) => {
			const b = viewport[(i + 1) % viewport.length]!;
			return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
		});
		const inside = cross.every((v) => v >= 0) || cross.every((v) => v <= 0);
		const center = {
			x: viewport.reduce((s, v) => s + v.x, 0) / 4,
			y: viewport.reduce((s, v) => s + v.y, 0) / 4,
		};
		drag = {
			id: event.pointerId,
			renderer: drawnRenderer,
			invert: transform.invert,
			dx: inside ? center.x - p.x : 0,
			dy: inside ? center.y - p.y : 0,
		};
		map.setPointerCapture(event.pointerId);
		if (!inside) pan(drag.invert(p));
	}
	function move(event: PointerEvent) {
		if (!drag || drag.id !== event.pointerId) return;
		if (drag.renderer !== readRenderer()) {
			drag = undefined;
			return;
		}
		const p = pointer(event);
		pan(drag.invert({ x: p.x + drag.dx, y: p.y + drag.dy }));
	}
	function stop(event: PointerEvent) {
		if (drag?.id !== event.pointerId) return;
		if (event.type === 'pointerup') move(event);
		drag = undefined;
		if (map.hasPointerCapture(event.pointerId))
			map.releasePointerCapture(event.pointerId);
	}
</script>

<aside class="knowledge-workspace-minimap" aria-label="Minimap">
	{#if !embedded}
		<ObsidianButton
			text="Minimap"
			ariaLabel={open ? 'Collapse minimap' : 'Expand minimap'}
			onClick={() => (open = !open)}
		/>
	{/if}
	<canvas
		bind:this={map}
		hidden={!open}
		style={embedded
			? 'display: block; width: 100%; height: auto; aspect-ratio: 3 / 2'
			: 'width: 180px; height: 120px'}
		role="button"
		tabindex="0"
		aria-label="Minimap: drag or click to pan, scroll to zoom; arrow keys move the viewport"
		onpointerdown={start}
		onpointermove={move}
		onpointerup={stop}
		onpointercancel={stop}
		onlostpointercapture={() => (drag = undefined)}
		onkeydown={(event) => {
			if (!transform || viewport.length !== 4) return;
			const deltas: Record<string, [number, number]> = {
				ArrowLeft: [-10, 0],
				ArrowRight: [10, 0],
				ArrowUp: [0, -10],
				ArrowDown: [0, 10],
			};
			const delta = deltas[event.key];
			if (delta) {
				event.preventDefault();
				pan(
					transform.invert({
						x: viewport.reduce((s, v) => s + v.x, 0) / 4 + delta[0],
						y: viewport.reduce((s, v) => s + v.y, 0) / 4 + delta[1],
					}),
				);
			}
		}}
	></canvas>
</aside>
