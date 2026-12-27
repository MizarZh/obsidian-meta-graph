import type { PlanarEdgeRoute } from '@/layouts/planar-geometry';
import type Sigma from 'sigma';
import type { Coordinates, MouseCoords } from 'sigma/types';
import type {
	RuntimeNodeAttributes,
	RuntimeEdgeAttributes,
} from '@/graph/model/graphology-adapter';

import { isCanvasParallelEdge } from './sigma-parallel-edge-policy';

type Renderer = Sigma<RuntimeNodeAttributes, RuntimeEdgeAttributes>;
type Picks = {
	getNodeAtPosition: (point: Coordinates) => string | null;
	getEdgeAtPoint: (x: number, y: number) => string | null;
};
type Disc = Coordinates & { id: string };
const CELL = 40;
// Sigma 3 reads a half-resolution buffer. Leave boundary and overlap
// decisions to WebGL, including fractional DPR and odd viewport dimensions.
const MARGIN = 4;

export class HoverGrid {
	private readonly origin: Coordinates;
	private dx = 0;
	private dy = 0;
	private readonly segments: {
		a: Coordinates;
		b: Coordinates;
		pad: number;
		halfWidth: number;
		arrowWidth: number;
		arrowReach: number;
		length: number;
	}[] = [];
	private cells = new Map<string, Disc[]>();
	private left = Infinity;
	private right = -Infinity;
	private top = Infinity;
	private bottom = -Infinity;
	private padding = 0;
	private fallback = false;
	private readonly buffer?: {
		width: number;
		height: number;
		dpr: number;
		down: number;
	};

	constructor(
		private readonly sigma: Renderer,
		routes?: ReadonlyMap<string, PlanarEdgeRoute>,
	) {
		this.origin = sigma.framedGraphToViewport({ x: 0, y: 0 });
		const positions = new Map<string, Coordinates>();
		const graph = sigma.getGraph();
		const dims = sigma.getDimensions();
		const canvas = sigma.getCanvases().nodes;
		// Sigma 3 retains the initial picking ratio when moving between
		// displays, even after resizing its canvases to the new DPR.
		const gl = sigma as unknown as {
			pixelRatio?: number;
			pickingDownSizingRatio?: number;
		};
		const down = gl.pickingDownSizingRatio ?? 2,
			dpr = gl.pixelRatio ?? 1;
		const factor = down / dpr;
		if (
			canvas &&
			canvas.width === dims.width &&
			canvas.height === dims.height &&
			factor > 0 &&
			dims.width >= factor &&
			dims.height >= factor
		)
			this.buffer = { ...dims, down, dpr };
		graph.forEachNode((id, attrs) => {
			if (this.fallback) return;
			const display = sigma.getNodeDisplayData(id);
			if (!display || attrs.flowTextBox) {
				this.fallback = true;
				return;
			}
			const { x, y } = sigma.framedGraphToViewport(display);
			positions.set(id, { x, y });
			// Include hidden and bend nodes in the native edge envelope.
			this.left = Math.min(this.left, x);
			this.right = Math.max(this.right, x);
			this.top = Math.min(this.top, y);
			this.bottom = Math.max(this.bottom, y);
			if (attrs.isBend) return;
			// The active node may gain up to three pixels without reindexing.
			const r =
				Math.max(
					sigma.scaleSize(attrs.size),
					sigma.scaleSize(display.size),
				) +
				3 +
				MARGIN;
			if (!Number.isFinite(r + x + y) || r > 128) {
				this.fallback = true;
				return;
			}
			this.padding = Math.max(this.padding, r);
			const disc = { id, x, y };
			for (
				let j = Math.floor((y - r) / CELL);
				j <= Math.floor((y + r) / CELL);
				j++
			) {
				for (
					let i = Math.floor((x - r) / CELL);
					i <= Math.floor((x + r) / CELL);
					i++
				) {
					const key = i + ':' + j;
					let bucket = this.cells.get(key);
					if (!bucket) this.cells.set(key, (bucket = []));
					bucket.push(disc);
				}
			}
		});
		if (this.fallback) return;
		let reach = 0;
		graph.forEachEdge((_id, attrs, source, target) => {
			if (isCanvasParallelEdge(attrs, [source, target])) return;
			const a = positions.get(source),
				b = positions.get(target);
			if (!a || !b) {
				this.fallback = true;
				return;
			}
			// Cover selection, feather, arrowhead and target radius even
			// when a very short edge points back past its source.
			const base = Math.max(
				1,
				sigma.scaleSize(attrs.size || 1),
				sigma.getSetting?.('minEdgeThickness') ?? 1,
			);
			const lane = 4 * Math.abs(attrs.parallelLane ?? 0);
			const arrow = attrs.type?.includes('arrow')
				? base * Math.max(1, attrs.arrowSize ?? 1)
				: 0;
			const halfWidth = (base + 2) / 2 + lane;
			const arrowWidth = arrow * 1.5 + lane;
			const arrowReach = arrow ? this.padding + 3 * arrow : 0;
			const pad = MARGIN + Math.max(halfWidth, arrowReach + arrowWidth);
			if (!Number.isFinite(pad)) this.fallback = true;
			reach = Math.max(reach, pad);
			const path = routes?.get(_id);
			// Include outer arcs in the envelope even when the detailed reject
			// index reaches its limit. A chord can miss a routed relationship.
			let start = a;
			for (let i = 0; i < (path?.commands.length ?? 1); i++) {
				const end =
					path && i < path.commands.length - 1
						? sigma.graphToViewport(path.commands[i]!.to)
						: b;
				this.left = Math.min(this.left, end.x);
				this.right = Math.max(this.right, end.x);
				this.top = Math.min(this.top, end.y);
				this.bottom = Math.max(this.bottom, end.y);
				if (this.segments.length <= 4096) {
					const hasArrow =
						!path ||
						i === (path.arrowSegment ?? path.commands.length - 1);
					this.segments.push({
						a: start,
						b: end,
						pad,
						halfWidth,
						arrowWidth,
						arrowReach: hasArrow ? arrowReach : 0,
						length: Math.hypot(end.x - start.x, end.y - start.y),
					});
				}
				start = end;
			}
		});
		this.padding += reach + MARGIN;
	}

	// Use Sigma's last rendered matrix, not the camera state which can
	// already be one frame ahead of the picking framebuffer.
	syncTranslation(): void {
		const current = this.sigma.framedGraphToViewport({ x: 0, y: 0 });
		this.dx = current.x - this.origin.x;
		this.dy = current.y - this.origin.y;
	}

	// undefined delegates to the framebuffer; null is a definite miss.
	node({ x, y }: Coordinates): string | null | undefined {
		if (this.fallback) return undefined;
		const bucket = this.cells.get(
			Math.floor((x - this.dx) / CELL) +
				':' +
				Math.floor((y - this.dy) / CELL),
		);
		if (!bucket) return null;
		const sample = this.sample(x, y);
		if (!sample) return undefined;
		let { sampleX, sampleY } = sample;
		const { margin } = sample;
		sampleX -= this.dx;
		sampleY -= this.dy;
		let hit: string | null = null;
		for (const p of bucket) {
			const data = this.sigma.getNodeDisplayData(p.id);
			if (!data) return undefined;
			if (data.hidden) continue;
			const r = this.sigma.scaleSize(data.size);
			const distance = Math.hypot(sampleX - p.x, sampleY - p.y);
			if (data.type !== 'circle') return undefined;
			if (distance > r + margin) continue;
			if (hit !== null || distance >= r - margin) return undefined;
			hit = p.id;
		}
		return hit;
	}

	private sample(x: number, y: number) {
		// Sigma 3 uses a half-resolution GL viewport, truncated on odd
		// dimensions. Match its bottom-up readPixels fragment centers at 1x.
		// Retain the conservative boundary for fractional display scaling.
		let sampleX = x,
			sampleY = y,
			margin = MARGIN;
		if (this.buffer) {
			// Keep Sigma's operation order. A DPR infinitesimally above 1
			// can otherwise move a boundary sample into the next pixel.
			const { width, height, down, dpr } = this.buffer;
			const w = Math.floor((width * dpr) / down),
				h = Math.floor((height * dpr) / down);
			const px = Math.floor((x / down) * dpr),
				py = Math.floor(height / down - (y / down) * dpr);
			if (px < 0 || py < 0 || px >= w || py >= h) return undefined;
			sampleX = ((px + 0.5) * width) / w;
			sampleY = ((h - py - 0.5) * height) / h;
			margin = 0.5;
		}
		return { sampleX, sampleY, margin };
	}

	outside(x: number, y: number): boolean {
		if (this.fallback) return false;
		const sample = this.sample(x, y);
		if (!sample) return false;
		x = sample.sampleX - this.dx;
		y = sample.sampleY - this.dy;
		if (
			x < this.left - this.padding ||
			x > this.right + this.padding ||
			y < this.top - this.padding ||
			y > this.bottom + this.padding
		)
			return true;
		// Bound pointer work on dense graphs. Any plausible hit stays native.
		if (this.segments.length > 4096) return false;
		for (const {
			a,
			b,
			pad,
			length,
			halfWidth,
			arrowWidth,
			arrowReach,
		} of this.segments) {
			if (
				x < Math.min(a.x, b.x) - pad ||
				x > Math.max(a.x, b.x) + pad ||
				y < Math.min(a.y, b.y) - pad ||
				y > Math.max(a.y, b.y) + pad
			)
				continue;
			// Project the picking fragment into the line's coordinate system.
			// Check the wider arrow only near the target, including short edges
			// whose arrow can extend behind the source. Never resolve hits here.
			if (!length) return false;
			const dx = b.x - a.x,
				dy = b.y - a.y;
			const along = ((x - a.x) * dx + (y - a.y) * dy) / length;
			const side = Math.abs((x - a.x) * dy - (y - a.y) * dx) / length;
			const { margin } = sample;
			if (along > length + margin) continue;
			if (along >= -margin && side <= halfWidth + margin) return false;
			if (
				arrowReach &&
				along >= length - arrowReach - margin &&
				side <= arrowWidth + margin
			)
				return false;
		}
		return true;
	}
}

/** Only replace the sole Sigma 3 mouse-move listener. Its original handler
 * retains all enter/leave semantics. Touch, moveBody and clicks stay native. */
export function installHoverPicking(
	sigma: Renderer,
	moving: () => boolean,
	finish?: () => void,
	getRoutes?: () => ReadonlyMap<string, PlanarEdgeRoute> | undefined,
): () => void {
	const mouse = sigma.getMouseCaptor();
	const handlers = mouse.listeners?.('mousemove');
	const pick = sigma as unknown as Picks;
	const node = pick.getNodeAtPosition,
		edge = pick.getEdgeAtPoint;
	const win = sigma.getContainer().ownerDocument.defaultView;
	if (!win || handlers?.length !== 1 || !node || !edge) return () => {};
	const handle = handlers[0]!;
	let grid: HoverGrid | undefined;
	const invalidate = () => {
		grid = undefined;
	};
	const camera = sigma.getCamera();
	let ratio = camera.ratio,
		angle = camera.angle;
	let pendingTransform = false;
	const cameraUpdated = () => {
		if (
			ratio === camera.ratio &&
			angle === camera.angle &&
			ratio !== undefined
		)
			return;
		invalidate();
		pendingTransform = true;
	};
	const rendered = () => {
		ratio = camera.ratio;
		angle = camera.angle;
		pendingTransform = false;
		grid?.syncTranslation();
	};
	let frame: number | undefined, pending: MouseCoords | undefined;
	const cancel = () => {
		if (frame !== undefined) win.cancelAnimationFrame(frame);
		frame = undefined;
		pending = undefined;
	};
	const flush = () => {
		const event = pending;
		frame = undefined;
		pending = undefined;
		if (!event) return;
		if (
			moving() ||
			pendingTransform ||
			(mouse.isMouseDown && !grid) ||
			sigma.getCamera().isAnimated()
		) {
			handle(event);
			return;
		}
		const index = (grid ??= new HoverGrid(sigma, getRoutes?.()));
		let result: string | null | undefined;
		// Restrict the private compatibility shim to this synchronous callback.
		// Sigma queries the same point twice when leaving a hovered node.
		pick.getNodeAtPosition = (point) => {
			if (point !== event) return node.call(sigma, point);
			if (result === undefined) {
				result = index.node(point);
				if (result === undefined) result = node.call(sigma, point);
			}
			return result;
		};
		pick.getEdgeAtPoint = (x, y) =>
			index.outside(x, y) ? null : edge.call(sigma, x, y);
		try {
			handle(event);
		} finally {
			pick.getNodeAtPosition = node;
			pick.getEdgeAtPoint = edge;
			finish?.();
		}
	};
	const enqueue = (event: MouseCoords) => {
		pending = event;
		if (frame === undefined) frame = win.requestAnimationFrame(flush);
	};
	mouse.off('mousemove', handle);
	mouse.on('mousemove', enqueue);
	mouse.on('mouseleave', cancel);
	mouse.on('mousedown', cancel);
	sigma.on('afterProcess', invalidate);
	sigma.on('resize', invalidate);
	camera.on('updated', cameraUpdated);
	sigma.on('afterRender', rendered);
	return () => {
		cancel();
		invalidate();
		mouse.off('mousemove', enqueue);
		mouse.off('mouseleave', cancel);
		mouse.off('mousedown', cancel);
		mouse.on('mousemove', handle);
		sigma.off('afterProcess', invalidate);
		sigma.off('resize', invalidate);
		camera.off('updated', cameraUpdated);
		sigma.off('afterRender', rendered);
	};
}
