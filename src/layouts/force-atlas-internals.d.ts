// Graphology ForceAtlas2 0.10 exposes only whole solves in its public types.
declare module 'graphology-layout-forceatlas2/defaults.js' {
	const defaults: import('graphology-layout-forceatlas2').ForceAtlas2Settings;
	export default defaults;
}

declare module 'graphology-layout-forceatlas2/helpers.js' {
	type Graph = import('@/graph/model/graphology-adapter').RuntimeGraph;
	export function graphToByteArrays(
		graph: Graph,
		weight: (id: string, attributes: Record<string, unknown>) => number,
	): { nodes: Float32Array; edges: Float32Array };
	export function assignLayoutChanges(
		graph: Graph,
		nodes: Float32Array,
	): void;
	export function validateSettings(
		settings: import('graphology-layout-forceatlas2').ForceAtlas2Settings,
	): { message: string } | null;
}

declare module 'graphology-layout-forceatlas2/iterate.js' {
	export default function iterate(
		settings: import('graphology-layout-forceatlas2').ForceAtlas2Settings,
		nodes: Float32Array,
		edges: Float32Array,
	): void;
}
