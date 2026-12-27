import Graph from 'graphology';
import { it, expect, vi } from 'vitest';
import { applyOrthogonalFlowEdges } from '@/layouts/elk-flow-layout';
import { CanvasTextWidthCache } from '@/graph/renderers/sigma/canvas-text-metrics';
import { SigmaParallelEdgeLayer } from '@/graph/renderers/sigma/sigma-parallel-edge-layer';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';

vi.mock('sigma', () => ({ default: class {} }));

it('preserves the Sigma edge index and badge order when Flow adds routed geometry', () => {
	const graph: RuntimeGraph = new Graph({ multi: true });
	const node = {
		label: '',
		path: '',
		folder: '',
		tags: [],
		domains: [],
		color: 'blue',
	};
	graph.addNode('a', { ...node, x: 0, y: 0, size: 8 });
	graph.addNode('b', { ...node, x: 100, y: 40, size: 8 });
	graph.addDirectedEdgeWithKey('link', 'a', 'b', {
		relation: 'related',
		hidden: false,
		type: 'arrow',
		label: '',
		forceLabel: false,
		parallelCount: 2,
		size: 1,
		lineStyle: 'solid',
		color: 'red',
	});
	let current: RuntimeGraph = graph;
	const view = {
		requestAnimationFrame: () => 1,
		cancelAnimationFrame: vi.fn(),
	};
	const canvas = {
		ownerDocument: { defaultView: view },
		style: {},
		getContext: () => ({ setTransform: vi.fn(), clearRect: vi.fn() }),
	};
	const container = {
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	};
	const listeners = new Set<() => void>();
	const sigma = {
		createCanvasContext: vi.fn(),
		getCanvases: () => ({ 'parallel-edges': canvas }),
		getContainer: () => container,
		getDimensions: () => ({ width: 800, height: 600 }),
		on: (_: string, cb: () => void) => listeners.add(cb),
		off: (_: string, cb: () => void) => listeners.delete(cb),
		killLayer: vi.fn(),
		getSetting: () => 1,
		scaleSize: (v: number) => v,
		getCamera: () => ({ getState: () => ({ ratio: 1 }) }),
	};
	const layer = new SigmaParallelEdgeLayer(
		sigma as unknown as ConstructorParameters<
			typeof SigmaParallelEdgeLayer
		>[0],
		() => current,
		() => ({ selectedEdgeColor: 'blue', mutedEdgeColor: 'gray' }),
		() => 1,
		new CanvasTextWidthCache(),
	);
	const route = vi.fn<(visual: { runtimeEdgeIds: string[] }) => void>();
	Object.assign(layer, {
		readLabelStyle: () => ({ background: 'white' }),
		getRoute: route,
	});
	const badge = vi.fn();
	listeners.add(badge);
	const paint = () => listeners.forEach((draw) => draw());
	paint();
	expect(route.mock.calls[0]?.[0].runtimeEdgeIds).toEqual(['link']);
	const paths = applyOrthogonalFlowEdges(current);
	expect(paths.get('link')?.commands.length).toBeGreaterThan(1);
	expect(current.edges()).toEqual(['link']);
	expect(current.nodes()).toEqual(['a', 'b']);
	route.mockClear();
	paint();
	expect(badge).toHaveBeenCalledTimes(2);
	expect(route.mock.invocationCallOrder[0]).toBeLessThan(
		badge.mock.invocationCallOrder[1]!,
	);
	expect(route.mock.calls[0]?.[0]).toMatchObject({
		edgeId: 'link',
		runtimeEdgeIds: current.edges(),
	});
	const scan = vi.spyOn(current, 'forEachEdge');
	paint();
	expect(scan).not.toHaveBeenCalled();
	current.clearEdges();
	paint();
	current = new Graph();
	paint();
	expect(graph.listenerCount('edgeDropped')).toBe(0);
	layer.kill();
	expect(current.listenerCount('edgeDropped')).toBe(0);
});
