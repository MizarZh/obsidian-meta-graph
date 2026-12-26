import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import { createMinimapTransform } from './minimap-geometry';
import { runtimeVisibilityRevision } from './runtime-graph';

const mutations = [
	'nodeAdded',
	'nodeDropped',
	'edgeAdded',
	'edgeDropped',
	'cleared',
	'edgesCleared',
	'nodeAttributesUpdated',
	'edgeAttributesUpdated',
	'eachNodeAttributesUpdated',
	'eachEdgeAttributesUpdated',
] as const;

// Coalesce graph events between samples. Camera motion only changes the overlay.
export class MinimapLayer {
	private graph?: RuntimeGraph;
	private dirty = true;
	private revision = -1;
	private muted = '';
	private width = 0;
	private height = 0;
	project: ReturnType<typeof createMinimapTransform>;
	constructor(readonly canvas: HTMLCanvasElement) {}
	private invalidate = () => {
		this.dirty = true;
	};
	dispose(): void {
		for (const event of mutations) this.graph?.off(event, this.invalidate);
		this.graph = undefined;
		this.project = undefined;
	}
	update(
		graph: RuntimeGraph,
		width: number,
		height: number,
		pixelWidth: number,
		pixelHeight: number,
		muted: string,
	): boolean {
		if (graph !== this.graph) {
			this.dispose();
			this.graph = graph;
			for (const event of mutations) graph.on(event, this.invalidate);
			this.dirty = true;
		}
		const revision = runtimeVisibilityRevision(graph);
		if (
			!this.dirty &&
			revision === this.revision &&
			this.muted === muted &&
			this.width === width &&
			this.height === height &&
			this.canvas.width === pixelWidth &&
			this.canvas.height === pixelHeight
		)
			return false;
		const context = this.canvas.getContext('2d');
		if (!context) return false;
		if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
		if (this.canvas.height !== pixelHeight)
			this.canvas.height = pixelHeight;
		context.setTransform(
			pixelWidth / width,
			0,
			0,
			pixelHeight / height,
			0,
			0,
		);
		context.clearRect(0, 0, width, height);
		this.width = width;
		this.height = height;
		this.muted = muted;
		this.revision = revision;
		this.dirty = false;
		this.project = paint(context, graph, width, height, muted);
		return true;
	}
}

function paint(
	context: CanvasRenderingContext2D,
	graph: RuntimeGraph,
	width: number,
	height: number,
	muted: string,
) {
	const nodes: Array<{
		id: string;
		x: number;
		y: number;
		hidden: boolean;
		color: string;
	}> = [];
	graph.forEachNode((id, a) => {
		if (!a.isBend && Number.isFinite(a.x) && Number.isFinite(a.y))
			nodes.push({
				id,
				x: a.x,
				y: a.y,
				hidden: Boolean(a.hidden),
				color: a.color,
			});
	});
	// Hidden members keep their space, so timeline playback does not rescale the map.
	const project = createMinimapTransform(nodes, width, height);
	if (!project) return;

	const visible = new Map(
		nodes
			.filter((n) => !n.hidden)
			.map((n) => [n.id, { ...n, ...project(n) }]),
	);

	context.strokeStyle = muted;
	context.globalAlpha = 0.25;
	context.lineWidth = 0.5;
	context.beginPath();
	const seen = new Set<string>();
	graph.forEachEdge((id, a, source, target) => {
		const logical = a.logicalEdgeId ?? id;
		if (a.hidden || seen.has(logical) || seen.size >= 4000) return;
		const from = visible.get(a.logicalSource ?? source),
			to = visible.get(a.logicalTarget ?? target);
		if (!from || !to) return;
		seen.add(logical);
		context.moveTo(from.x, from.y);
		context.lineTo(to.x, to.y);
	});
	context.stroke();
	context.globalAlpha = 1;
	for (const n of visible.values()) {
		context.fillStyle = n.color || '#888';
		context.beginPath();
		context.arc(n.x, n.y, 1.5, 0, Math.PI * 2);
		context.fill();
	}
	return project;
}
