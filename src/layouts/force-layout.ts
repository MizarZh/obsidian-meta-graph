import { createDeterministicForceGraph } from '@/layouts/deterministic-force-graph';
import forceAtlas2 from 'graphology-layout-forceatlas2';
import defaults from 'graphology-layout-forceatlas2/defaults.js';
import {
	assignLayoutChanges,
	graphToByteArrays,
	validateSettings,
} from 'graphology-layout-forceatlas2/helpers.js';
import iterate from 'graphology-layout-forceatlas2/iterate.js';
import workerSource from '@/layouts/force-atlas-source';
import type { AtlasRequest } from '@/layouts/force-atlas-worker';
import type {
	RuntimeEdgeAttributes,
	RuntimeGraph,
} from '@/graph/model/graphology-adapter';
import {
	compactGraphGroups,
	createGraphGroupLinks,
} from '@/layouts/graph-group-layout';
import type { LayoutEngine } from '@/layouts/layout-engine';

export interface GraphForceSettings {
	centerForce: number;
	repelForce: number;
	linkForce: number;
	dragLinkForce: number;
	returnForce: number;
	linkDistance: number;
}

export const DEFAULT_GRAPH_FORCE_SETTINGS: GraphForceSettings = {
	centerForce: 1,
	repelForce: 10,
	linkForce: 1,
	dragLinkForce: 1,
	returnForce: 1,
	linkDistance: 250,
};

export class ForceAtlasLayout implements LayoutEngine {
	constructor(
		private readonly spacing = 1,
		private readonly forceSettings: GraphForceSettings = DEFAULT_GRAPH_FORCE_SETTINGS,
		private readonly groupByNode: ReadonlyMap<string, string> = new Map(),
		private readonly useWorker = false,
		private readonly isStale: () => boolean = () => false,
		private readonly options: {
			stable?: boolean;
			iterations?: number;
			yieldControl?: () => Promise<void>;
		} = {},
	) {}

	async apply(graph: RuntimeGraph): Promise<void> {
		if (this.options.stable) {
			if (this.isStale()) return;
			const working = createDeterministicForceGraph(graph);
			const groups = new Map(
				[...this.groupByNode].sort(([a], [b]) =>
					a < b ? -1 : a > b ? 1 : 0,
				),
			);
			// Keep a fixed solve independent of worker timing and fallback histories.
			await new ForceAtlasLayout(
				this.spacing,
				this.forceSettings,
				groups,
				this.useWorker,
				this.isStale,
				{ iterations: 250, yieldControl: this.options.yieldControl },
			).apply(working);
			if (this.isStale()) return;
			working.forEachNode((id, { x, y }) =>
				graph.mergeNodeAttributes(id, { x, y, fixed: false }),
			);
			return;
		}
		graph.forEachNode((node, attributes) => {
			graph.setNodeAttribute(node, 'fixed', false);
			if (
				!Number.isFinite(attributes.x) ||
				!Number.isFinite(attributes.y)
			) {
				graph.mergeNodeAttributes(node, {
					x: 0,
					y: 0,
				});
			}
		});
		// Layout owns positions, not visibility. Preserve style and endpoint hiding.

		if (graph.order < 2) {
			return;
		}

		const layoutGraph = createForceAtlasGroupGraph(graph, this.groupByNode);
		const iterations =
			this.options.iterations ?? (graph.order < 50 ? 150 : 250);
		const settings = getForceAtlasSettings(
			layoutGraph,
			this.spacing,
			this.forceSettings,
		);
		const solveLocally = async (): Promise<void> => {
			if (layoutGraph.order < 200) {
				forceAtlas2.assign(layoutGraph, { iterations, settings });
				return;
			}
			await assignForceAtlasInSlices(
				layoutGraph,
				iterations,
				settings,
				this.isStale,
				this.options.yieldControl,
			);
		};
		if (
			this.useWorker &&
			workerSource &&
			layoutGraph.order >= 200 &&
			typeof Worker !== 'undefined' &&
			typeof Blob !== 'undefined'
		) {
			try {
				await assignForceAtlasInWorker(
					layoutGraph,
					iterations,
					settings,
					this.isStale,
				);
			} catch {
				if (this.isStale()) return;
				await solveLocally();
			}
		} else {
			await solveLocally();
		}
		if (this.isStale()) return;
		if (layoutGraph !== graph) {
			graph.forEachNode((nodeId) => {
				graph.mergeNodeAttributes(nodeId, {
					x: layoutGraph.getNodeAttribute(nodeId, 'x'),
					y: layoutGraph.getNodeAttribute(nodeId, 'y'),
				});
			});
		}
		normalizeLinkDistance(
			graph,
			this.spacing,
			this.forceSettings.linkDistance,
		);
		compactGraphGroups(
			graph,
			this.groupByNode,
			this.spacing,
			this.forceSettings.linkDistance,
		);
	}
}

// Repeated assign() calls reset displacement and convergence state. Mirror
// Graphology's synchronous loop with one pair of matrices across all slices.
async function assignForceAtlasInSlices(
	graph: RuntimeGraph,
	iterations: number,
	settings: ReturnType<typeof getForceAtlasSettings>,
	isStale: () => boolean,
	yieldControl = () =>
		new Promise<void>((resolve) => window.setTimeout(resolve, 0)),
): Promise<void> {
	// Give the host a turn after graph preparation, before allocating the
	// solver matrices. A stale layout must not start a new solve.
	await yieldControl();
	if (isStale()) return;
	let deadline = performance.now() + 8;
	const { options, nodes, edges } = prepareSolve(graph, settings);
	for (let i = 0; i < iterations; i++) {
		if ((i > 0 && i % 25 === 0) || performance.now() >= deadline) {
			await yieldControl();
			if (isStale()) return;
			deadline = performance.now() + 8;
		}
		iterate(options, nodes, edges);
	}
	assignLayoutChanges(graph, nodes);
}

function prepareSolve(
	graph: RuntimeGraph,
	settings: ReturnType<typeof getForceAtlasSettings>,
) {
	const options = { ...defaults, ...settings };
	const error = validateSettings(options);
	if (error)
		throw new Error('graphology-layout-forceatlas2: ' + error.message);
	const { nodes, edges } = graphToByteArrays(graph, (_, { weight }) =>
		typeof weight === 'number' && !Number.isNaN(weight) ? weight : 1,
	);
	return { options, nodes, edges };
}

async function assignForceAtlasInWorker(
	graph: RuntimeGraph,
	iterations: number,
	settings: ReturnType<typeof getForceAtlasSettings>,
	isStale: () => boolean,
): Promise<void> {
	if (isStale()) return;
	const url = URL.createObjectURL(
		new Blob([workerSource], { type: 'text/javascript' }),
	);
	let worker: Worker;
	try {
		worker = new Worker(url);
	} finally {
		URL.revokeObjectURL(url);
	}
	let timer: number | undefined;
	try {
		const request: AtlasRequest = {
			...prepareSolve(graph, settings),
			iterations,
		};
		const result = await new Promise<Float32Array | undefined>(
			(resolve, reject) => {
				worker.onmessage = ({ data }: MessageEvent<Float32Array>) =>
					resolve(data);
				worker.onerror = worker.onmessageerror = () =>
					reject(new Error('ForceAtlas2 worker failed'));
				// The solver sends only the final matrix. Cancel obsolete work independently.
				timer = window.setInterval(() => {
					if (isStale()) resolve(undefined);
				}, 50);
				worker.postMessage(request, [
					request.nodes.buffer,
					request.edges.buffer,
				]);
			},
		);
		if (result && !isStale()) assignLayoutChanges(graph, result);
	} finally {
		window.clearInterval(timer);
		worker.terminate();
	}
}

function createForceAtlasGroupGraph(
	graph: RuntimeGraph,
	groupByNode: ReadonlyMap<string, string>,
): RuntimeGraph {
	const groupLinks = createGraphGroupLinks(
		groupByNode,
		graph
			.nodes()
			.filter((nodeId) => !graph.getNodeAttribute(nodeId, 'isBend')),
	);
	if (groupLinks.length === 0) {
		return graph;
	}
	const layoutGraph = graph.copy();
	for (const [index, link] of groupLinks.entries()) {
		const attributes: RuntimeEdgeAttributes & { weight: number } = {
			relation: 'related',
			type: 'line',
			size: 0,
			color: '',
			hidden: true,
			label: '',
			forceLabel: false,
			lineStyle: 'solid',
			arrowStyle: 'filled',
			semantic: false,
			weight: 2,
		};
		layoutGraph.addUndirectedEdgeWithKey(
			createUniqueGroupEdgeId(layoutGraph, index),
			link.source,
			link.target,
			attributes,
		);
	}
	return layoutGraph;
}

function createUniqueGroupEdgeId(graph: RuntimeGraph, index: number): string {
	const base = `__meta_graph_group_edge_${index + 1}__`;
	let edgeId = base;
	let suffix = 2;
	while (graph.hasEdge(edgeId)) {
		edgeId = `${base}_${suffix}`;
		suffix += 1;
	}
	return edgeId;
}

function getForceAtlasSettings(
	graph: RuntimeGraph,
	spacing: number,
	forceSettings: GraphForceSettings,
) {
	const distanceScale = Math.max(forceSettings.linkDistance, 1) / 250;
	return {
		...forceAtlas2.inferSettings(graph),
		barnesHutOptimize: graph.order > 80,
		barnesHutTheta: graph.order > 500 ? 0.8 : 0.5,
		gravity: Math.max(forceSettings.centerForce, 0),
		scalingRatio:
			0.8 *
			Math.max(forceSettings.repelForce, 0.1) *
			spacing *
			spacing *
			distanceScale *
			distanceScale,
		edgeWeightInfluence: Math.min(
			Math.max(forceSettings.linkForce, 0) * 1.5,
			5,
		),
		slowDown: 2.5,
	};
}

function normalizeLinkDistance(
	graph: RuntimeGraph,
	spacing: number,
	linkDistance: number,
): void {
	const targetDistance = (Math.max(linkDistance, 1) / 100) * spacing;
	const currentDistance = readMedianEdgeDistance(graph);
	if (!currentDistance || !Number.isFinite(currentDistance)) {
		return;
	}
	const scale = targetDistance / currentDistance;
	if (!Number.isFinite(scale) || scale <= 0) {
		return;
	}
	const center = getGraphCenter(graph);
	graph.forEachNode((node, attributes) => {
		if (attributes.isBend) {
			return;
		}
		graph.mergeNodeAttributes(node, {
			x: center.x + (attributes.x - center.x) * scale,
			y: center.y + (attributes.y - center.y) * scale,
		});
	});
}

function readMedianEdgeDistance(graph: RuntimeGraph): number | undefined {
	const distances = graph
		.edges()
		.filter((edge) => !graph.getEdgeAttribute(edge, 'hidden'))
		.map((edge) => {
			const source = graph.getNodeAttributes(graph.source(edge));
			const target = graph.getNodeAttributes(graph.target(edge));
			const distance = Math.hypot(
				target.x - source.x,
				target.y - source.y,
			);
			return Number.isFinite(distance) && distance > 0
				? distance
				: undefined;
		})
		.filter((distance): distance is number => distance !== undefined)
		.sort((left, right) => left - right);
	if (distances.length === 0) {
		return undefined;
	}
	const middle = Math.floor(distances.length / 2);
	return distances.length % 2 === 0
		? ((distances[middle - 1] ?? 0) + (distances[middle] ?? 0)) / 2
		: distances[middle];
}

function getGraphCenter(graph: RuntimeGraph): { x: number; y: number } {
	let x = 0;
	let y = 0;
	let count = 0;
	graph.forEachNode((_, attributes) => {
		if (attributes.isBend) {
			return;
		}
		x += attributes.x;
		y += attributes.y;
		count += 1;
	});
	return count > 0 ? { x: x / count, y: y / count } : { x: 0, y: 0 };
}
