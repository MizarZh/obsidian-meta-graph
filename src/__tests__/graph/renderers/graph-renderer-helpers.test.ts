import { describe, expect, it } from 'vitest';
import Graph from 'graphology';
import type {
	RuntimeEdgeAttributes,
	RuntimeGraph,
	RuntimeNodeAttributes,
} from '@/graph/model/graphology-adapter';
import type { GraphPalette } from '@/graph/styles/graph-styles';
import {
	findOpenDisplayPosition,
	getCubeFaceIdForNode,
	hasCubeDisplayOverlap,
	isCubeFaceId,
} from '@/graph/renderers/cube-3d/cube-faces';
import {
	getLinkEndpointId,
	hasFiniteCoordinates,
	syncForce3DDataStyles,
	toForce3DData,
} from '@/graph/renderers/force-3d/force-3d-data';
import {
	createConnectionDragState,
	getFinishedConnection,
	isConnectionDragStart,
	updateConnectionDragState,
	type ConnectionDragRenderer,
} from '@/graph/renderers/renderer-interaction';
import {
	getNodeLabelBox,
	getRotatedNodeLabelBox,
	getZoomAwareLabelSize,
} from '@/graph/renderers/sigma/sigma-label-geometry';
import {
	reduceSigmaEdge,
	reduceSigmaNode,
} from '@/graph/renderers/sigma/sigma-hover-policy';

const palette: GraphPalette = {
	node: '#111111',
	selected: '#222222',
	edge: '#333333',
	mutedNode: '#555555',
	mutedEdge: '#666666',
	label: '#777777',
	labelBackground: 'rgba(0, 0, 0, 0.8)',
};

describe('graph renderer helpers', () => {
	it('converts runtime graph nodes and links for Force 3D', () => {
		const graph = createRuntimeGraph();

		const data = toForce3DData(graph);

		expect(data.nodes).toEqual([
			expect.objectContaining({
				id: 'A.md',
				label: 'A',
				color: '#111111',
				size: 8,
				path: 'A.md',
				isPrimary: true,
				x: 1,
				y: 2,
			}),
			expect.objectContaining({
				id: 'B.md',
				label: 'B',
				color: '#222222',
				size: 6,
				path: 'B.md',
				x: 3,
				y: 4,
			}),
		]);
		expect(data.links).toEqual([
			{
				id: 'A-to-B',
				source: 'A.md',
				target: 'B.md',
				color: '#333333',
				size: 2,
				label: 'custom',
				forceLabel: true,
				directed: true,
				hidden: false,
			},
		]);
	});

	it('reuses cached Force 3D physics state when hidden nodes are restored', () => {
		const graph = createRuntimeGraph();
		const initialData = toForce3DData(graph);
		const cachedNode = initialData.nodes.find(
			(node) => node.id === 'B.md',
		)!;
		const cachedLink = initialData.links[0]!;
		Object.assign(cachedNode, {
			x: 30,
			y: 40,
			z: 50,
			vx: 0.1,
			vy: 0.2,
			vz: 0.3,
		});
		cachedLink.source = initialData.nodes[0]!;
		cachedLink.target = cachedNode;
		const nodeCache = new Map(
			initialData.nodes.map((node) => [node.id, node]),
		);
		const linkCache = new Map(
			initialData.links.map((link) => [link.id, link]),
		);

		graph.mergeNodeAttributes('B.md', { hidden: true });

		const hiddenData = toForce3DData(graph, nodeCache, linkCache);

		expect(hiddenData.nodes.map((node) => node.id)).toEqual(['A.md']);
		expect(hiddenData.links).toEqual([]);

		graph.mergeNodeAttributes('B.md', { hidden: false });

		const restoredData = toForce3DData(graph, nodeCache, linkCache);
		const restoredNode = restoredData.nodes.find(
			(node) => node.id === 'B.md',
		);

		expect(restoredNode).toBe(cachedNode);
		expect(restoredNode).toMatchObject({
			x: 30,
			y: 40,
			z: 50,
			vx: 0.1,
			vy: 0.2,
			vz: 0.3,
		});
		expect(restoredData.links[0]).toBe(cachedLink);
		expect(restoredData.links[0]).toMatchObject({
			source: 'A.md',
			target: 'B.md',
		});
	});

	it('applies the same Force 3D attributes on refresh and creation without resetting simulation coordinates', () => {
		const graph = createRuntimeGraph();
		graph.mergeNodeAttributes('A.md', { opacity: 0.4 });
		const data = toForce3DData(graph);
		const node = data.nodes[0]!;
		expect(node.opacity).toBe(0.4);
		Object.assign(node, { x: 30, y: 40, z: 50, vx: 0.1 });
		graph.mergeNodeAttributes('A.md', {
			label: 'New name',
			path: 'New name.md',
			type: 'diamond',
			opacity: 1,
			isPrimary: false,
			isContext: true,
			color: '#abcdef',
			size: 9,
		});
		const result = syncForce3DDataStyles(graph, data);
		expect(result.nodeLabelIds).toEqual(new Set(['A.md']));
		expect(node).not.toHaveProperty('opacity');
		expect(node).toEqual({
			...toForce3DData(graph).nodes[0],
			x: 30,
			y: 40,
			z: 50,
			vx: 0.1,
		});
	});

	it('syncs Force 3D style fields without replacing graph data', () => {
		const graph = createRuntimeGraph();
		const data = toForce3DData(graph);
		const source = data.nodes[0]!;
		const target = data.nodes[1]!;
		data.links[0]!.source = source;
		data.links[0]!.target = target;

		graph.mergeNodeAttributes('A.md', {
			color: '#abcdef',
			size: 12,
			isContext: true,
		});
		graph.mergeEdgeAttributes('A-to-B', {
			color: '#fedcba',
			size: 4,
			label: 'updated',
			forceLabel: true,
			type: 'line',
			hidden: true,
		});

		const result = syncForce3DDataStyles(graph, data);

		expect(data.nodes[0]).toBe(source);
		expect(data.links[0]!.source).toBe(source);
		expect(data.links[0]!.target).toBe(target);
		expect(result.nodeLabelIds.size).toBe(0);
		expect(result.linkLabelIds).toEqual(new Set(['A-to-B']));
		expect(result.nodeStyleChanged).toBe(true);
		expect(result.linkStyleChanged).toBe(true);
		expect(result.linkVisibilityChanged).toBe(true);
		expect(data.nodes[0]).toMatchObject({
			color: '#abcdef',
			size: 12,
			isContext: true,
		});
		expect(data.links[0]).toMatchObject({
			color: '#fedcba',
			size: 4,
			label: 'updated',
			directed: false,
			hidden: true,
		});
	});

	it.each(['dashed', 'dotted', 'dash-dot', 'solid'] as const)(
		'preserves and updates Force 3D %s patterns without replacing physics data',
		(lineStyle) => {
			const graph = createRuntimeGraph();
			graph.setEdgeAttribute('A-to-B', 'lineStyle', lineStyle);
			const data = toForce3DData(graph);
			const link = data.links[0]!;
			expect(link.lineStyle ?? 'solid').toBe(lineStyle);
			link.source = data.nodes[0]!;
			link.target = data.nodes[1]!;
			const next = lineStyle === 'solid' ? 'dashed' : 'solid';
			graph.setEdgeAttribute('A-to-B', 'lineStyle', next);
			const result = syncForce3DDataStyles(graph, data);
			expect(result.linkStyleChanged).toBe(true);
			expect(result.linkVisibilityChanged).toBe(false);
			expect(data.links[0]).toBe(link);
			expect(link.source).toBe(data.nodes[0]);
			expect(link.target).toBe(data.nodes[1]);
			expect(link.lineStyle ?? 'solid').toBe(next);
			expect(syncForce3DDataStyles(graph, data).linkStyleChanged).toBe(
				false,
			);
		},
	);

	it('tracks Force 3D node shape updates', () => {
		const graph = createRuntimeGraph();
		const data = toForce3DData(graph);

		graph.mergeNodeAttributes('A.md', { type: 'star' });

		const result = syncForce3DDataStyles(graph, data);

		expect(result.nodeShapeChanged).toBe(true);
		expect(data.nodes[0]).toMatchObject({ shape: 'star' });
	});

	it('tracks Force 3D visibility-only updates separately', () => {
		const graph = createRuntimeGraph();
		const data = toForce3DData(graph);

		graph.mergeNodeAttributes('A.md', { hidden: true });
		graph.mergeEdgeAttributes('A-to-B', { hidden: true });

		const result = syncForce3DDataStyles(graph, data);

		expect(result.nodeStyleChanged).toBe(false);
		expect(result.linkStyleChanged).toBe(false);
		expect(result.nodeVisibilityChanged).toBe(true);
		expect(result.linkVisibilityChanged).toBe(true);
		expect(data.nodes[0]?.hidden).toBe(true);
		expect(data.links[0]?.hidden).toBe(true);
	});

	it('reads Force 3D endpoint ids and finite coordinates', () => {
		expect(getLinkEndpointId({ id: 'A.md' } as never)).toBe('A.md');
		expect(getLinkEndpointId(undefined)).toBe('');
		expect(
			hasFiniteCoordinates({
				id: 'A.md',
				label: 'A',
				color: '#111111',
				size: 8,
				path: 'A.md',
				x: 1,
				y: 2,
				z: 3,
			}),
		).toBe(true);
	});

	it('maps cube groups and display positions', () => {
		expect(isCubeFaceId('cube-left')).toBe(true);
		expect(isCubeFaceId('unknown')).toBe(false);
		expect(getCubeFaceIdForNode('A.md', 'cube-right')).toBe('cube-right');
		expect(getCubeFaceIdForNode('A.md', undefined)).toMatch(/^cube-/u);
		expect(
			hasCubeDisplayOverlap({ x: 0, y: 0 }, { x: 0.05, y: 0.05 }),
		).toBe(true);

		const position = findOpenDisplayPosition(3, [
			{ x: 0, y: 0 },
			{ x: 0.1, y: 0.1 },
		]);

		expect(position.x).toBeGreaterThanOrEqual(-0.72);
		expect(position.x).toBeLessThanOrEqual(0.72);
		expect(position.y).toBeGreaterThanOrEqual(-0.72);
		expect(position.y).toBeLessThanOrEqual(0.72);
	});

	it('creates and updates shared connection drag state', () => {
		const renderer = createDragRenderer();
		const event = createPointerEvent({
			ctrlKey: true,
			button: 0,
			x: 70,
			y: 80,
		});

		expect(isConnectionDragStart(event)).toBe(true);
		expect(
			isConnectionDragStart(
				createPointerEvent({
					metaKey: true,
					button: 0,
					x: 70,
					y: 80,
				}),
			),
		).toBe(true);

		const start = createConnectionDragState(renderer, 'A.md', {
			x: 12,
			y: 24,
		});
		const updated = updateConnectionDragState(renderer, start, event);

		expect(start).toEqual({
			sourceNodeId: 'A.md',
			x1: 10,
			y1: 20,
			x2: 12,
			y2: 24,
		});
		expect(updated).toEqual({
			sourceNodeId: 'A.md',
			targetNodeId: 'B.md',
			x1: 10,
			y1: 20,
			x2: 70,
			y2: 80,
		});
		expect(getFinishedConnection(updated)).toEqual({
			sourceNodeId: 'A.md',
			targetNodeId: 'B.md',
		});
	});

	it('keeps Trace fading authoritative over local and pinned Sigma focus', () => {
		const node = { ...createNodeAttributes(), opacity: 0.18 };
		const edge = { ...createEdgeAttributes(), opacity: 0.18 };
		const state = {
			traceActive: true,
			localHover: true,
			activeHoverNodeId: 'other',
			pinnedNodeId: 'other',
			hoveredNeighborhood: new Set(['other']),
			forceLabels: false,
		};
		const base = {
			...state,
			traceActive: false,
			activeHoverNodeId: undefined,
			pinnedNodeId: undefined,
		};
		expect(reduceSigmaNode('A.md', node, state, palette)).toEqual(
			reduceSigmaNode('A.md', node, base, palette),
		);
		expect(reduceSigmaEdge(edge, state, palette, ['A.md', 'B.md'])).toEqual(
			reduceSigmaEdge(edge, base, palette, ['A.md', 'B.md']),
		);
		expect(
			reduceSigmaEdge(
				edge,
				{ ...state, activeHoverNodeId: 'A.md' },
				palette,
				['A.md', 'B.md'],
			).size,
		).toBe(edge.size);
		expect(
			reduceSigmaNode(
				'A.md',
				node,
				{ ...state, selectedNodeId: 'A.md' },
				palette,
			).highlighted,
		).toBe(true);
		expect(
			reduceSigmaEdge(
				edge,
				{ ...state, selectedEdgeId: 'edge' },
				palette,
				['A.md', 'B.md'],
				'edge',
			).size,
		).toBeGreaterThan(edge.size);
		expect(
			reduceSigmaNode(
				'A.md',
				node,
				{ ...state, traceActive: false },
				palette,
			).color,
		).not.toEqual(reduceSigmaNode('A.md', node, state, palette).color);
	});

	it('reduces Sigma node and edge hover display state', () => {
		const node = createNodeAttributes();
		const edge = createEdgeAttributes();
		const emphasisState = {
			activeHoverNodeId: 'other',
			localHover: false,
			hoveredNeighborhood: new Set(['other']),
			forceLabels: false,
		};
		expect(
			reduceSigmaNode('A.md', node, emphasisState, palette).color,
		).toBe(node.color);
		expect(
			reduceSigmaEdge(edge, emphasisState, palette, ['A.md', 'B.md'])
				.size,
		).toBe(edge.size);
		expect(
			reduceSigmaNode(
				'A.md',
				node,
				{ ...emphasisState, pinnedNodeId: 'other' },
				palette,
			).color,
		).toBe(palette.mutedNode);

		expect(
			reduceSigmaNode(
				'A.md',
				node,
				{
					selectedNodeId: 'A.md',
					hoveredNeighborhood: new Set(['A.md']),
					forceLabels: false,
				},
				palette,
			),
		).toMatchObject({
			color: palette.selected,
			size: node.size + 3,
			highlighted: true,
			forceLabel: true,
			zIndex: 3,
		});
		expect(
			reduceSigmaNode(
				'A.md',
				node,
				{
					selectedNodeId: 'A.md',
					hoveredNeighborhood: new Set(['A.md']),
					forceLabels: false,
					sizeRatio: 4,
				},
				palette,
			),
		).toMatchObject({ size: node.size + 3 });
		expect(
			reduceSigmaEdge(
				edge,
				{ selectedEdgeId: 'edge', sizeRatio: 4 },
				palette,
				['A.md', 'B.md'],
				'edge',
			),
		).toMatchObject({ size: edge.size + 8 });
		expect(
			reduceSigmaNode(
				'C.md',
				node,
				{
					activeHoverNodeId: 'A.md',
					hoveredNeighborhood: new Set(['A.md', 'B.md']),
					forceLabels: true,
				},
				palette,
			),
		).toMatchObject({
			color: palette.mutedNode,
			label: null,
			forceLabel: false,
			zIndex: 0,
		});
		expect(
			reduceSigmaEdge(edge, { activeHoverNodeId: 'A.md' }, palette, [
				'A.md',
				'B.md',
			]),
		).toMatchObject({
			size: edge.size + 1,
			arrowBaseSize: edge.size,
			zIndex: 2,
		});
		expect(
			reduceSigmaEdge(edge, { activeHoverNodeId: 'C.md' }, palette, [
				'A.md',
				'B.md',
			]),
		).toMatchObject({ color: palette.mutedEdge, size: 0.4, zIndex: 0 });
		const selectedEdge = reduceSigmaEdge(
			{ ...edge, logicalEdgeId: 'logical-edge' },
			{ selectedEdgeId: 'logical-edge' },
			palette,
			['A.md', 'B.md'],
			'segment-2',
		);
		expect(selectedEdge).toMatchObject({
			color: palette.selected,
			size: edge.size + 2,
			arrowBaseSize: edge.size,
			zIndex: 3,
		});
		expect(
			reduceSigmaEdge(
				{ ...edge, logicalEdgeId: 'logical-edge' },
				{ hoveredEdgeId: 'logical-edge' },
				palette,
				['A.md', 'B.md'],
				'segment-1',
			),
		).toMatchObject({
			size: edge.size + 2,
			arrowBaseSize: edge.size,
			zIndex: 2,
		});
		expect(
			reduceSigmaEdge(
				{ ...edge, logicalEdgeId: 'other-edge' },
				{
					activeHoverNodeId: 'A.md',
					pinnedNodeId: 'A.md',
					hoveredEdgeId: 'other-edge',
				},
				palette,
				['C.md', 'D.md'],
				'other-edge-segment',
			),
		).toMatchObject({
			color: palette.mutedEdge,
			size: 0.4,
			zIndex: 0,
		});
		expect(
			reduceSigmaNode(
				'B.md',
				node,
				{
					hoveredNeighborhood: new Set(),
					forceLabels: true,
					forceMotionActive: true,
				},
				palette,
			),
		).toMatchObject({ label: node.label, forceLabel: true });
		expect(
			reduceSigmaEdge(edge, { forceMotionActive: true }, palette, [
				'A.md',
				'B.md',
			]),
		).toEqual(reduceSigmaEdge(edge, {}, palette, ['A.md', 'B.md']));
	});

	it('computes Sigma label geometry independent of renderer lifecycle', () => {
		expect(getZoomAwareLabelSize(14, undefined, true)).toBe(14);
		expect(getZoomAwareLabelSize(14, (size) => size * 2, false)).toBe(14);
		expect(getZoomAwareLabelSize(14, (size) => size * 2, true)).toBe(28);
		expect(getNodeLabelBox(10, 20, 5, 30, 12, 5, 'right')).toEqual({
			x: 15,
			y: 14,
			textX: 20,
			textY: 20,
			textAlign: 'left',
		});
		expect(getNodeLabelBox(10, 20, 5, 30, 12, 5, 'center')).toEqual({
			x: -5,
			y: 14,
			textX: 10,
			textY: 20,
			textAlign: 'center',
		});
		expect(getNodeLabelBox(10, 20, 5, 30, 12, 5, 'right', 14)).toEqual({
			x: 24,
			y: 14,
			textX: 29,
			textY: 20,
			textAlign: 'left',
		});
		expect(getRotatedNodeLabelBox(5, 30, 12, 5, 7, -1, 'left')).toEqual({
			x: 12,
			y: -6,
			textX: 17,
			textY: 0,
			textAlign: 'left',
		});
		expect(getRotatedNodeLabelBox(5, 30, 12, 5, 14, -1, 'left')).toEqual({
			x: 19,
			y: -6,
			textX: 24,
			textY: 0,
			textAlign: 'left',
		});
		expect(getRotatedNodeLabelBox(5, 30, 12, 5, 7, 1, 'center')).toEqual({
			x: -15,
			y: -6,
			textX: 0,
			textY: 0,
			textAlign: 'center',
		});
	});
});

function createRuntimeGraph(): RuntimeGraph {
	const graph = new Graph<
		RuntimeNodeAttributes,
		RuntimeEdgeAttributes,
		Record<string, never>
	>({ multi: true, type: 'mixed' });
	graph.addNode('A.md', {
		label: 'A',
		x: 1,
		y: 2,
		size: 8,
		color: '#111111',
		path: 'A.md',
		folder: '',
		domains: [],
		tags: [],
		isPrimary: true,
	});
	graph.addNode('B.md', {
		label: 'B',
		x: 3,
		y: 4,
		size: 6,
		color: '#222222',
		path: 'B.md',
		folder: '',
		domains: [],
		tags: [],
	});
	graph.addNode('__bend', {
		label: '',
		x: 0,
		y: 0,
		size: 0,
		color: '#000000',
		path: '__bend',
		folder: '',
		domains: [],
		tags: [],
		isBend: true,
	});
	graph.addDirectedEdgeWithKey('A-to-B', 'A.md', 'B.md', {
		relation: 'leads-to',
		type: 'arrow',
		size: 2,
		color: '#333333',
		hidden: false,
		label: 'custom',
		forceLabel: true,
		lineStyle: 'solid',
	});
	return graph;
}

function createNodeAttributes(): RuntimeNodeAttributes {
	return {
		label: 'A',
		x: 1,
		y: 2,
		size: 8,
		color: '#111111',
		path: 'A.md',
		folder: '',
		domains: [],
		tags: [],
	};
}

function createEdgeAttributes(): RuntimeEdgeAttributes {
	return {
		relation: 'leads-to',
		type: 'arrow',
		size: 2,
		color: '#333333',
		hidden: false,
		label: 'custom',
		forceLabel: true,
		lineStyle: 'solid',
	};
}

function createDragRenderer(): ConnectionDragRenderer {
	return {
		getViewportPosition: (event) => ({
			x: event.clientX,
			y: event.clientY,
		}),
		getNodeAtViewportPosition: (position) =>
			position.x >= 50 ? 'B.md' : 'A.md',
		getNodeViewportPosition: (nodeId) =>
			nodeId === 'A.md' ? { x: 10, y: 20 } : undefined,
	};
}

function createPointerEvent({
	ctrlKey = false,
	metaKey = false,
	button,
	x,
	y,
}: {
	ctrlKey?: boolean;
	metaKey?: boolean;
	button: number;
	x: number;
	y: number;
}): PointerEvent {
	return {
		ctrlKey,
		metaKey,
		button,
		clientX: x,
		clientY: y,
	} as PointerEvent;
}

it('scales only cross-branch opacity and preserves interactive colors', () => {
	const data = {
		...createEdgeAttributes(),
		logicalEdgeId: 'bridge',
		opacity: 0.5,
		color: '#315da6',
	};
	const flowBranchFade = {
		strength: 0.25,
		weights: new Map([['bridge', 0.8]]),
	};
	const draw = (state: Parameters<typeof reduceSigmaEdge>[1]) =>
		reduceSigmaEdge(data, state, palette, ['A', 'B'], 'segment').color;
	expect(draw({ flowBranchFade })).toBe('rgba(49, 93, 166, 0.4)');
	expect(
		draw({ flowBranchFade: { strength: 0.9, weights: new Map() } }),
	).toBe(draw({}));
	for (const state of [
		{ activeHoverNodeId: 'A' },
		{ activeHoverNodeId: 'B', pinnedNodeId: 'B' },
		{ hoveredEdgeId: 'bridge' },
		{ selectedEdgeId: 'bridge' },
		{ traceActive: true },
	])
		expect(draw({ ...state, flowBranchFade })).toBe(draw(state));
	expect(data.opacity).toBe(0.5);
});
