import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	createRepulsion,
	type RepulsionRequest,
} from '@/layouts/force-repulsion';
import { forceManyBody } from 'd3-force';

vi.mock('@/layouts/force-repulsion-source', () => ({ default: 'worker' }));

function makeNodes(length = 1000) {
	return Array.from({ length }, (_, index) => ({
		index,
		x: index,
		y: index * 0.5,
		vx: 0,
		vy: 0,
	}));
}

class TestWorker {
	static instances: TestWorker[] = [];
	constructor() {
		TestWorker.instances.push(this);
	}
	onmessage?: (event: { data: ArrayBuffer }) => void;
	onerror?: () => void;
	terminate = vi.fn();
	postMessage = vi.fn<(request: RepulsionRequest) => void>();
	reply(value: number) {
		this.onmessage?.({ data: new Float64Array(2000).fill(value).buffer });
	}
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	TestWorker.instances = [];
});

describe('interactive repulsion', () => {
	it('computes the same normalized impulses as D3 in the worker', async () => {
		const scope = {
			onmessage: undefined as
				undefined | ((e: { data: RepulsionRequest }) => void),
			postMessage: vi.fn(),
		};
		vi.stubGlobal('self', scope);
		await import('@/layouts/force-repulsion-worker');
		const nodes = makeNodes(30);
		const values = new Float64Array(nodes.flatMap((n) => [n.x, n.y]));
		const reference = forceManyBody()
			.strength(-2)
			.distanceMin(1)
			.distanceMax(6);
		reference.initialize?.(nodes, Math.random);
		reference(1);
		scope.onmessage?.({
			data: { buffer: values.buffer, strength: -2, min: 1, max: 6 },
		});
		expect(scope.postMessage).toHaveBeenCalledWith(values.buffer, {
			transfer: [values.buffer],
		});
		expect([...values]).toEqual(nodes.flatMap((n) => [n.vx, n.vy]));
	});

	it('keeps one request in flight and scales cached impulses by current alpha until stale', () => {
		vi.stubGlobal('Worker', TestWorker);
		const nodes = makeNodes();
		const force = createRepulsion(-2, 1, 6);
		force.initialize?.(nodes, Math.random);
		const worker = TestWorker.instances[0]!;
		force(1);
		expect(nodes[0]!.vx).toBeLessThan(0);
		worker.reply(4);
		nodes[0]!.vx = 0;
		force(0.5);
		force(0.25);
		expect(nodes[0]!.vx).toBe(3);
		expect(worker.postMessage).toHaveBeenCalledTimes(2);
		force(1);
		force(1);
		nodes[0]!.vx = 0;
		force(1);
		expect(nodes[0]!.vx).toBeLessThan(0);
		force.dispose();
	});

	it('discards stale samples across an idle pause and stops a stalled worker', () => {
		const now = vi.spyOn(performance, 'now').mockReturnValue(0);
		vi.stubGlobal('Worker', TestWorker);
		const nodes = makeNodes();
		const force = createRepulsion(-2, 1, 6);
		force.initialize?.(nodes, Math.random);
		const worker = TestWorker.instances[0]!;
		force(1);
		worker.reply(100);
		now.mockReturnValue(2000);
		nodes[0]!.vx = 0;
		force(1);
		expect(nodes[0]!.vx).toBeLessThan(0);
		now.mockReturnValue(4000);
		force(1);
		expect(worker.terminate).toHaveBeenCalledOnce();
	});

	it('ignores late replies after invalidation, replacement and disposal', () => {
		vi.stubGlobal('Worker', TestWorker);
		const force = createRepulsion(-2, 1, 6);
		force.initialize?.(makeNodes(), Math.random);
		force(1);
		const nodes = makeNodes();
		force.initialize?.(nodes, Math.random);
		const [old, current] = TestWorker.instances;
		expect(old!.terminate).toHaveBeenCalledOnce();
		force(1);
		force.invalidate();
		current!.reply(100);
		old!.reply(100);
		force(1);
		expect(nodes[0]!.vx).toBeLessThan(0);
		force.dispose();
		current!.reply(100);
		expect(current!.terminate).toHaveBeenCalledOnce();
	});

	it('keeps small graphs synchronous and recovers from worker failures', () => {
		vi.stubGlobal('Worker', TestWorker);
		const force = createRepulsion(-2, 1, 6);
		force.initialize?.(makeNodes(999), Math.random);
		expect(TestWorker.instances).toHaveLength(0);
		const nodes = makeNodes();
		force.initialize?.(nodes, Math.random);
		const worker = TestWorker.instances[0]!;
		force(1);
		worker.onerror?.();
		expect(worker.terminate).toHaveBeenCalledOnce();
		nodes[0]!.vx = 0;
		force(1);
		expect(nodes[0]!.vx).toBeLessThan(0);
		expect(worker.postMessage).toHaveBeenCalledOnce();
	});
});
