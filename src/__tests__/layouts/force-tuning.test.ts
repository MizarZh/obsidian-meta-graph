import Graph from 'graphology';
import type {
	Simulation,
	SimulationNodeDatum,
	SimulationLinkDatum,
} from 'd3-force';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import { D3ForceSimulation } from '@/layouts/d3-force-simulation';
import {
	DEFAULT_GRAPH_FORCE_SETTINGS,
	ForceAtlasLayout,
} from '@/layouts/force-layout';

type Node = SimulationNodeDatum & { id: string };
type Internals = {
	simulation?: Simulation<Node, SimulationLinkDatum<Node>>;
	applyTick(): void;
};
type Kind = 'chain' | 'star' | 'clusters';

function createGraph(kind: Kind, count = 16): RuntimeGraph {
	const graph: RuntimeGraph = new Graph({ multi: true, type: 'mixed' });
	for (let i = 0; i < count; i++)
		graph.addNode(String(i), {
			x: Math.cos(i * 2.4) * (1 + i / 4),
			y: Math.sin(i * 2.4) * (1 + i / 4),
			size: 7,
			label: '',
			color: '#888',
			path: '',
			folder: '',
			domains: [],
			tags: [],
		});
	const add = (a: number, b: number) =>
		graph.addEdge(String(a), String(b), {
			relation: 'related',
			type: 'line',
			size: 1,
			color: '#888',
			hidden: false,
			label: '',
			forceLabel: false,
			lineStyle: 'solid',
		});
	if (kind === 'chain') for (let i = 1; i < count; i++) add(i - 1, i);
	if (kind === 'star') for (let i = 1; i < count; i++) add(0, i);
	if (kind === 'clusters') {
		for (let i = 0; i < 16; i++)
			for (let j = i + 1; j < 16; j++)
				if (Math.floor(i / 8) === Math.floor(j / 8)) add(i, j);
		add(7, 8);
	}
	return graph;
}

beforeEach(() =>
	vi.stubGlobal('window', {
		setTimeout: vi.fn(),
		clearTimeout: vi.fn(),
	}),
);
afterEach(() => vi.unstubAllGlobals());

async function measure(kind: Kind, scale = 1) {
	const graph = createGraph(kind);
	await new ForceAtlasLayout().apply(graph);
	graph.updateEachNodeAttributes((_id, attributes) => ({
		...attributes,
		x: attributes.x * scale,
		y: attributes.y * scale,
	}));
	const renderer = {
		runtimeGraph: graph,
		beginForceMotion: vi.fn(),
		endForceMotion: vi.fn(),
		clearHeldBounds: vi.fn(),
		viewportToGraphPosition: (p: { x: number; y: number }) => p,
		syncForcePositions: vi.fn(),
	};
	const controller = new D3ForceSimulation(graph, renderer, scale);
	const internal = controller as unknown as Internals;
	const distance = (DEFAULT_GRAPH_FORCE_SETTINGS.linkDistance / 100) * scale;
	let tickCount = 0;
	let maxStep = 0;
	const tick = () => {
		const simulation = internal.simulation;
		if (!simulation) return;
		const before = graph
			.nodes()
			.map((id) => [
				graph.getNodeAttribute(id, 'x'),
				graph.getNodeAttribute(id, 'y'),
			]);
		simulation.stop().tick();
		internal.applyTick();
		graph.nodes().forEach((id, i) => {
			const { x, y } = graph.getNodeAttributes(id);
			if (!Number.isFinite(x) || !Number.isFinite(y))
				throw new Error('Non-finite position');
			maxStep = Math.max(
				maxStep,
				Math.hypot(x - before[i]![0]!, y - before[i]![1]!) / distance,
			);
		});
		tickCount++;
	};
	const start = graph.getNodeAttributes('0');
	const target = { x: start.x + distance * 2, y: start.y + distance };
	try {
		controller.drag('0', target);
		internal.simulation?.stop();
		for (let i = 0; i < 60; i++) tick();
		const pinError = Math.hypot(
			graph.getNodeAttribute('0', 'x') - target.x,
			graph.getNodeAttribute('0', 'y') - target.y,
		);
		controller.release('0');
		maxStep = 0;
		tickCount = 0;
		while (internal.simulation && tickCount < 600) tick();
		return {
			pinError,
			releaseStep: maxStep,
			settleTicks: tickCount,
			settled: !internal.simulation,
		};
	} finally {
		controller.stop();
	}
}

describe('force interaction tuning', () => {
	it('keeps a dragged group rigid while connected outside nodes simulate, then releases all members', () => {
		const graph = createGraph('chain');
		const renderer = {
			runtimeGraph: graph,
			beginForceMotion: vi.fn(),
			endForceMotion: vi.fn(),
			clearHeldBounds: vi.fn(),
			viewportToGraphPosition: (p: { x: number; y: number }) => p,
			syncForcePositions: vi.fn(),
		};
		const controller = new D3ForceSimulation(graph, renderer);
		const internal = controller as unknown as Internals;
		const positions = new Map(
			['0', '1'].map((id) => {
				const { x, y } = graph.getNodeAttributes(id);
				return [id, { x, y }] as const;
			}),
		);
		const outside = { ...graph.getNodeAttributes('2') };
		try {
			controller.beginGroupDrag(positions);
			expect(controller.moveGroupDrag({ x: 10, y: 5 })).toBe(true);
			for (let i = 0; i < 220; i++) {
				internal.simulation!.stop().tick();
				internal.applyTick();
			}
			for (const [id, p] of positions)
				expect(graph.getNodeAttributes(id)).toMatchObject({
					x: p.x + 10,
					y: p.y + 5,
					fixed: true,
				});
			expect(
				Math.hypot(
					graph.getNodeAttribute('2', 'x') - outside.x,
					graph.getNodeAttribute('2', 'y') - outside.y,
				),
			).toBeGreaterThan(0.1);
			expect(renderer.endForceMotion).not.toHaveBeenCalled();
			expect(internal.simulation?.alphaTarget()).toBe(0.12);
			controller.moveGroupDrag({ x: 1, y: -1 });
			expect(graph.getNodeAttribute('0', 'x')).toBe(
				positions.get('0')!.x + 11,
			);
			controller.releaseGroup();
			for (const id of positions.keys())
				expect(graph.getNodeAttribute(id, 'fixed')).toBe(false);
			expect(internal.simulation?.alphaTarget()).toBe(0);
			expect(controller.moveGroupDrag({ x: 1, y: 1 })).toBe(false);
			const releasedX = graph.getNodeAttribute('0', 'x');
			const simulation = internal.simulation!;
			for (let i = 0; i < 3; i++) {
				simulation.tick();
				internal.applyTick();
			}
			expect(internal.simulation).toBe(simulation);
			expect(graph.getNodeAttribute('0', 'x')).not.toBe(releasedX);
			expect(renderer.endForceMotion).not.toHaveBeenCalled();
			controller.beginGroupDrag(positions);
			controller.stop();
			for (const id of positions.keys())
				expect(graph.getNodeAttribute(id, 'fixed')).toBe(false);
		} finally {
			controller.stop();
		}
	});
	it.each(['chain', 'star'] as const)(
		'settles a static 150-node %s handoff within a bounded radius',
		async (kind) => {
			const graph = createGraph(kind, 150);
			await new ForceAtlasLayout().apply(graph);
			const radius = () => {
				const nodes = graph
					.nodes()
					.map((id) => graph.getNodeAttributes(id));
				const cx =
					nodes.reduce((sum, n) => sum + n.x, 0) / nodes.length;
				const cy =
					nodes.reduce((sum, n) => sum + n.y, 0) / nodes.length;
				return Math.sqrt(
					nodes.reduce(
						(sum, n) => sum + (n.x - cx) ** 2 + (n.y - cy) ** 2,
						0,
					) / nodes.length,
				);
			};
			const before = radius();
			const controller = new D3ForceSimulation(graph, {
				runtimeGraph: graph,
				beginForceMotion: vi.fn(),
				endForceMotion: vi.fn(),
				clearHeldBounds: vi.fn(),
				viewportToGraphPosition: (p) => p,
			});
			const internal = controller as unknown as Internals;
			controller.start();
			let ticks = 0;
			try {
				while (internal.simulation && ticks < 600) {
					internal.simulation.stop().tick();
					internal.applyTick();
					ticks++;
				}
				expect(radius() / before).toBeLessThan(5);
				expect(ticks).toBeLessThan(200);
				expect(internal.simulation).toBeUndefined();
			} finally {
				controller.stop();
			}
		},
	);
	it.each(['chain', 'star', 'clusters'] as const)(
		'%s keeps pinning exact and settles without large release jumps',
		async (kind) => {
			const tuned = await measure(kind);
			expect(tuned.pinError).toBeLessThan(1e-8);
			expect(tuned.settled).toBe(true);
			expect(tuned.releaseStep).toBeLessThan(0.067);
			expect(tuned.settleTicks).toBeLessThan(180);
		},
	);

	it('keeps relative motion consistent when graph spacing changes', async () => {
		const compact = await measure('chain', 0.5);
		const spread = await measure('chain', 2);
		// Barnes–Hut cell boundaries change with scale; allow small approximation drift.
		expect(
			Math.abs(compact.releaseStep / spread.releaseStep - 1),
		).toBeLessThan(0.05);
		expect(
			Math.abs(compact.settleTicks - spread.settleTicks),
		).toBeLessThanOrEqual(5);
	});
	it('publishes only the pointer target until the next tick and keeps distant clusters still', () => {
		const graph = createGraph('chain', 12);
		const other = { ...graph.getNodeAttributes('11') };
		const controller = new D3ForceSimulation(graph, {
			runtimeGraph: graph,
			beginForceMotion: vi.fn(),
			endForceMotion: vi.fn(),
			clearHeldBounds: vi.fn(),
			viewportToGraphPosition: (p) => p,
		});
		const internal = controller as unknown as Internals;
		const batch = vi.fn();
		graph.on('eachNodeAttributesUpdated', batch);
		try {
			const initial = graph.getNodeAttribute('1', 'x');
			controller.drag('0', { x: 6, y: 0 });
			expect(batch).not.toHaveBeenCalled();
			expect(graph.getNodeAttributes('0')).toMatchObject({
				fixed: true,
				x: 6,
				y: 0,
			});
			const solver = internal.simulation!.stop();
			for (let step = 0; step < 15; step++) {
				solver.tick();
				internal.applyTick();
			}
			expect(graph.getNodeAttribute('1', 'x')).toBeGreaterThan(initial);
			expect(graph.getNodeAttributes('11')).toEqual(other);
			controller.release('0');
			solver.tick();
			internal.applyTick();
			expect(graph.getNodeAttribute('0', 'x')).toBeLessThan(6);
			expect(graph.getNodeAttributes('11')).toEqual(other);
		} finally {
			controller.stop();
		}
	});

	it('uses a longer resting length for a bridge between two dense neighborhoods', () => {
		const graph = createGraph('clusters');
		const controller = new D3ForceSimulation(graph, {
			runtimeGraph: graph,
			beginForceMotion: vi.fn(),
			endForceMotion: vi.fn(),
			clearHeldBounds: vi.fn(),
			viewportToGraphPosition: (p) => p,
		});
		try {
			const solver = (controller as unknown as Internals).simulation!;
			const link = solver.force('link') as import('d3-force').ForceLink<
				Node,
				SimulationLinkDatum<Node>
			>;
			const lengths = link.links().map(link.distance());
			expect(lengths.at(-1)).toBeGreaterThan(lengths[0]!);
		} finally {
			controller.stop();
		}
	});

	it('limits topology relaxation to the changed neighborhood', () => {
		const graph = createGraph('chain', 10);
		const controller = new D3ForceSimulation(graph, {
			runtimeGraph: graph,
			beginForceMotion: vi.fn(),
			endForceMotion: vi.fn(),
			clearHeldBounds: vi.fn(),
			viewportToGraphPosition: (p) => p,
		});
		try {
			const initial = graph.getNodeAttribute('9', 'x');
			controller.start(new Set(['0']));
			const internal = controller as unknown as Internals;
			internal.simulation!.stop().tick(4);
			internal.applyTick();
			expect(graph.getNodeAttribute('9', 'x')).toBe(initial);
			expect(graph.getNodeAttribute('0', 'x')).not.toBe(1);
		} finally {
			controller.stop();
		}
	});

	it('cancels pending paced steps on a large scene and ignores stale callbacks', () => {
		const graph = createGraph('chain', 1000);
		const sync = vi.fn();
		const controller = new D3ForceSimulation(graph, {
			runtimeGraph: graph,
			beginForceMotion: vi.fn(),
			endForceMotion: vi.fn(),
			clearHeldBounds: vi.fn(),
			viewportToGraphPosition: (p) => p,
			syncForcePositions: sync,
		});
		const timer = vi.fn<(callback: () => void) => number>();
		vi.stubGlobal('window', { setTimeout: timer, clearTimeout: vi.fn() });
		timer.mockReturnValue(42);
		controller.start();
		const advance = timer.mock.calls[0]![0];
		advance();
		expect(sync).toHaveBeenCalledOnce();
		const stale = timer.mock.calls.at(-1)![0];
		controller.stop();
		expect(window.clearTimeout).toHaveBeenCalledWith(42);
		stale();
		expect(sync).toHaveBeenCalledOnce();
	});
	it('pulls neighbors through springs without adding velocity on pointer events', () => {
		const graph = createGraph('chain', 5);
		const controller = new D3ForceSimulation(graph, {
			runtimeGraph: graph,
			beginForceMotion: vi.fn(),
			endForceMotion: vi.fn(),
			clearHeldBounds: vi.fn(),
			viewportToGraphPosition: (p) => p,
		});
		try {
			const solver = (controller as unknown as Internals).simulation!;
			const other = solver.nodes()[1]!;
			controller.drag('0', { x: 3, y: 0 });
			controller.drag('0', { x: 6, y: 0 });
			expect(other.vx).toBe(0);
			expect(other.vy).toBe(0);
			solver.stop().tick();
			expect(other.vx).toBeGreaterThan(0);
		} finally {
			controller.stop();
		}
	});

	it('advances by elapsed time, caps catch-up and discards stale animation callbacks', () => {
		const now = vi.spyOn(performance, 'now').mockReturnValue(0);
		const requestAnimationFrame = vi.fn<
			(cb: FrameRequestCallback) => number
		>(() => 17);
		const cancelAnimationFrame = vi.fn();
		const host = {
			requestAnimationFrame,
			cancelAnimationFrame,
			setTimeout: vi.fn(),
			clearTimeout: vi.fn(),
		};
		const run = (times: number[]) => {
			now.mockReturnValue(0);
			const graph = createGraph('chain', 12);
			const sync = vi.fn();
			const c = new D3ForceSimulation(
				graph,
				{
					runtimeGraph: graph,
					beginForceMotion: vi.fn(),
					endForceMotion: vi.fn(),
					clearHeldBounds: vi.fn(),
					viewportToGraphPosition: (p) => p,
					syncForcePositions: sync,
				},
				1,
				DEFAULT_GRAPH_FORCE_SETTINGS,
				new Map(),
				undefined,
				host,
			);
			try {
				c.drag('0', { x: 6, y: 0 });
				c.release('0');
				for (const t of times) {
					now.mockReturnValue(t);
					requestAnimationFrame.mock.calls.at(-1)![0](t);
				}
				const snapshot = graph.mapNodes((_id, a) => [a.x, a.y]);
				const stale = requestAnimationFrame.mock.calls.at(-1)![0];
				c.stop();
				expect(cancelAnimationFrame).toHaveBeenCalledWith(17);
				sync.mockClear();
				stale(1000);
				expect(sync).not.toHaveBeenCalled();
				return snapshot;
			} finally {
				c.stop();
			}
		};
		try {
			expect(run([4, 12, 24, 36, 46, 57, 68])).toEqual(run([34, 68]));
			expect(run([1000])).toEqual(run([46]));
		} finally {
			now.mockRestore();
		}
	});
});
