import { expect, it, vi } from 'vitest';
import Graph from 'graphology';
import { Force3DRenderer } from '@/graph/renderers/force-3d/force-3d-renderer';

it('collapses transient labels outside the pinned neighborhood on hover switch and exit', () => {
	const graph = new Graph();
	const nodes = ['A', 'B', 'C', 'D'].map((id) => {
		graph.addNode(id);
		return { id, label: id.repeat(30) };
	});
	graph.addEdge('A', 'D');
	const expanded = new Set<string>();
	// Drive the renderer's frame queue without constructing a WebGL context.
	const renderer = Object.create(
		Force3DRenderer.prototype,
	) as Force3DRenderer;
	Object.assign(renderer, {
		graph,
		initialized: true,
		labelMaxWidth: 40,
		instance: { graphData: () => ({ nodes, links: [] }) },
		hoveredNeighborhood: new Set<string>(),
		pendingNodeLabelIds: new Set<string>(),
		pendingLinkLabelIds: new Set<string>(),
		pendingVisualFrame: 1,
		nodeLabelSprites: new Map(nodes.map(({ id }) => [id, id])),
		createTextSprite: (
			_text: string,
			_size: number,
			_scale: number,
			full: boolean,
		) => full,
		replaceSpriteTexture: (id: string, full: boolean) => {
			if (full) expanded.add(id);
			else expanded.delete(id);
		},
		refreshColorsWhenReady: vi.fn(),
		renderFrame: vi.fn(),
	});
	const flush = () => renderer['flushVisualUpdate']();
	renderer.togglePinnedHover('A');
	flush();
	expect(expanded).toEqual(new Set(['A', 'D']));
	renderer.setHovered('B');
	flush();
	expect(expanded).toEqual(new Set(['A', 'D', 'B']));
	renderer.setHovered('C');
	flush();
	expect(expanded).toEqual(new Set(['A', 'D', 'C']));
	renderer.setHovered(undefined);
	flush();
	expect(expanded).toEqual(new Set(['A', 'D']));
});
