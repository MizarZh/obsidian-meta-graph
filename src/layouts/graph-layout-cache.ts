import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import type { StableLayoutOptions } from '@/layouts/stable-layout';

// Keep only the last automatic solve per workspace. Renderer drags can mutate
// both the live graph and snapshot.positions, so never retain either here.
export class GraphLayoutCache {
	private entry?: { key: string; coordinates: Float64Array };

	key(graph: RuntimeGraph, options: StableLayoutOptions): string | undefined {
		if (graph.order === 0 || options.isStale?.()) return;
		const nodes = graph.nodes().map((id) => {
			const { size, hidden, isBend } = graph.getNodeAttributes(id);
			return [id, size, hidden, isBend];
		});
		// Stress skips bends, which must retain their live coordinates.
		if (nodes.some((node) => node[3])) return;
		const edges = graph.edges().map((id) => {
			const attributes = graph.getEdgeAttributes(id);
			return [
				id,
				graph.source(id),
				graph.target(id),
				graph.isUndirected(id),
				attributes.hidden,
				'weight' in attributes ? attributes.weight : 1,
			];
		});
		return JSON.stringify([
			options.networkLayout,
			options.graphSpacing,
			options.graphForceSettings,
			options.groups?.map(({ id, padding }) => [id, padding]),
			[...(options.groupByNode ?? [])],
			nodes,
			edges,
		]);
	}

	restore(graph: RuntimeGraph, key: string): boolean {
		if (this.entry?.key !== key) return false;
		const { coordinates } = this.entry;
		graph.nodes().forEach((id, i) =>
			graph.mergeNodeAttributes(id, {
				x: coordinates[2 * i]!,
				y: coordinates[2 * i + 1]!,
				fixed: false,
			}),
		);
		return true;
	}

	save(graph: RuntimeGraph, key: string): void {
		const coordinates = new Float64Array(2 * graph.order);
		graph.nodes().forEach((id, i) => {
			const { x, y } = graph.getNodeAttributes(id);
			coordinates[2 * i] = x;
			coordinates[2 * i + 1] = y;
		});
		if (coordinates.every(Number.isFinite))
			this.entry = { key, coordinates };
	}
}
