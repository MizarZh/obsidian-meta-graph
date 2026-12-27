import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ElkNode } from 'elkjs/lib/elk-api.js';
import {
	disposeFlowWorker,
	prepareFlowWorker,
	prepareLargeFlowWorker,
	prepareOpeningFlow,
	primeFlowWorker,
	solveFlowGraph,
} from '@/layouts/elk-runtime';

const { createLocal } = vi.hoisted(() => ({ createLocal: vi.fn() }));

vi.mock('elkjs/lib/elk-worker.min.js', async (importOriginal) => {
	const original =
		await importOriginal<typeof import('elkjs/lib/elk-worker.min.js')>();
	return {
		workerSource: () => '/* worker fixture */',
		Worker: class extends original.Worker {
			constructor() {
				super();
				createLocal();
			}
		},
	};
});

interface Request {
	id: number;
	cmd: string;
	algorithms?: string[];
	graph?: ElkNode;
}

class TestTransport extends EventTarget {
	static workers: TestTransport[] = [];
	readonly requests: Request[] = [];
	onmessage?: (event: { data: unknown }) => void;
	onerror?: () => void;
	onmessageerror?: () => void;
	terminate = vi.fn();

	constructor() {
		super();
		TestTransport.workers.push(this);
	}

	postMessage(message: Request) {
		this.requests.push(message);
	}

	reply(id: number, data?: ElkNode, error?: Error) {
		this.dispatchEvent(
			new MessageEvent('message', { data: { id, data, error } }),
		);
		this.onmessage?.({ data: { id, data, error } });
	}
}

function input(id: string): ElkNode {
	return {
		id,
		layoutOptions: { 'elk.algorithm': 'layered' },
		children: [{ id: 'n', width: 120, height: 44 }],
	};
}

function largeInput(): ElkNode {
	return {
		...input('large'),
		children: Array.from({ length: 49 }, (_, i) => ({ id: String(i) })),
	};
}

describe('Flow ELK transport', () => {
	beforeEach(() => {
		TestTransport.workers = [];
		createLocal.mockClear();
		vi.useFakeTimers();
		vi.stubGlobal('window', { setTimeout, clearTimeout });
		vi.stubGlobal('Worker', TestTransport);
	});

	afterEach(() => {
		disposeFlowWorker();
		vi.useRealTimers();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it('prepares only the active Flow view with large or grouped inputs', () => {
		const chart = {
			type: 'flow',
			source: 'query',
			query: { showIsolatedNodes: false, roots: [], maxNodes: 1000 },
			grouping: { groups: [] },
			curated: { files: [] },
		} as unknown as import('@/core/types').MetaGraphChart;
		prepareOpeningFlow();
		prepareOpeningFlow({ ...chart, type: 'graph' });
		prepareOpeningFlow(chart);
		prepareOpeningFlow({ ...chart, source: 'curated' });
		expect(TestTransport.workers).toHaveLength(0);
		chart.query.showIsolatedNodes = true;
		prepareOpeningFlow({
			...chart,
			layout: { ...chart.layout, flowLayout: 'stable-layered' },
		});
		expect(TestTransport.workers).toHaveLength(0);
		prepareOpeningFlow(chart);
		prepareOpeningFlow(chart);
		expect(TestTransport.workers).toHaveLength(1);
		expect(TestTransport.workers[0]!.requests.map((r) => r.cmd)).toEqual([
			'register',
		]);
	});
	it('joins identical solves across views and isolates mutable circular group results', async () => {
		let stale = false;
		const old = solveFlowGraph(largeInput(), () => stale);
		stale = true;
		const current = solveFlowGraph(largeInput());
		const other = solveFlowGraph(largeInput());
		const next = solveFlowGraph(input('next'));
		const worker = TestTransport.workers[0]!;
		expect(worker.terminate).not.toHaveBeenCalled();
		expect(worker.requests).toHaveLength(3);
		worker.reply(0);
		worker.reply(1, {
			id: 'large',
			children: [{ id: 'group', width: 10 }],
		});
		worker.reply(2, { id: 'next' });
		await vi.advanceTimersByTimeAsync(1);
		expect(await old).toBeUndefined();
		await next;
		(await current)!.children![0]!.width = 90;
		expect((await other)?.children?.[0]?.width).toBe(10);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(worker.terminate).toHaveBeenCalledOnce();
		prepareLargeFlowWorker(234, 670, false);
		expect((await solveFlowGraph(largeInput()))?.children?.[0]?.width).toBe(
			10,
		);
		expect(TestTransport.workers).toHaveLength(1);
	});

	it('bypasses pending and completed entries on refresh and rejects late cache writes', async () => {
		prepareFlowWorker();
		const worker = TestTransport.workers[0]!;
		const old = solveFlowGraph(input('a'));
		const refresh = solveFlowGraph(input('a'), undefined, true);
		const joined = solveFlowGraph(input('a'));
		worker.reply(0);
		worker.reply(2, { id: 'a', x: 2 });
		await vi.advanceTimersByTimeAsync(1);
		expect((await refresh)?.x).toBe(2);
		expect((await joined)?.x).toBe(2);
		worker.reply(1, { id: 'a', x: 1 });
		await vi.advanceTimersByTimeAsync(1);
		expect((await old)?.x).toBe(1);
		expect((await solveFlowGraph(input('a')))?.x).toBe(2);
		const again = solveFlowGraph(input('a'), undefined, true);
		expect(worker.requests).toHaveLength(4);
		worker.reply(3, { id: 'a', x: 3 });
		await vi.advanceTimersByTimeAsync(1);
		expect((await again)?.x).toBe(3);
		disposeFlowWorker();
		prepareFlowWorker();
		const reopened = solveFlowGraph(input('a'));
		expect(TestTransport.workers[1]?.requests).toHaveLength(2);
		disposeFlowWorker();
		expect(await reopened).toBeUndefined();
	});

	it('shares registration, isolates concurrent views and releases idle workers', async () => {
		const revoke = vi.spyOn(URL, 'revokeObjectURL');
		prepareFlowWorker();
		prepareFlowWorker();
		const first = solveFlowGraph(input('a'));
		const second = solveFlowGraph(input('b'));
		primeFlowWorker();
		expect(TestTransport.workers).toHaveLength(1);
		expect(revoke).toHaveBeenCalledOnce();
		const worker = TestTransport.workers[0]!;
		expect(worker.requests.map((request) => request.cmd)).toEqual([
			'register',
			'layout',
			'layout',
		]);
		expect(worker.requests[0]?.algorithms).toEqual(['layered']);
		worker.reply(0);
		worker.reply(2, { id: 'b', x: 2 });
		await vi.advanceTimersByTimeAsync(65_000);
		expect(await second).toEqual({ id: 'b', x: 2 });
		expect(worker.terminate).not.toHaveBeenCalled();
		worker.reply(1, { id: 'a', x: 1 });
		await vi.advanceTimersByTimeAsync(1);
		expect(await first).toEqual({ id: 'a', x: 1 });
		await vi.advanceTimersByTimeAsync(60_000);
		expect(worker.terminate).toHaveBeenCalledOnce();
		expect(createLocal).not.toHaveBeenCalled();
		prepareFlowWorker();
		expect(TestTransport.workers).toHaveLength(2);
	});

	it('primes only once and never substitutes warmup geometry for the real graph', async () => {
		prepareFlowWorker();
		const worker = TestTransport.workers[0]!;
		expect(worker.requests).toHaveLength(1);
		primeFlowWorker();
		primeFlowWorker();
		const real = solveFlowGraph(input('real'));
		expect(worker.requests.map((r) => r.graph?.id)).toEqual([
			undefined,
			'root',
			'real',
		]);
		worker.reply(0);
		worker.reply(1, { id: 'root', x: 100 });
		worker.reply(2, { id: 'real', x: 9 });
		await vi.advanceTimersByTimeAsync(1);
		expect(await real).toEqual({ id: 'real', x: 9 });
		primeFlowWorker();
		expect(worker.requests).toHaveLength(3);
	});

	it.each(['onerror', 'onmessageerror', 'registration', 'timeout'] as const)(
		'recovers live requests locally on %s, ignoring superseded work',
		async (failure) => {
			prepareFlowWorker();
			let stale = false;
			const live = solveFlowGraph(input('a'));
			const skipped = solveFlowGraph(input('b'), () => stale);
			const worker = TestTransport.workers[0]!;
			stale = true;
			if (failure === 'registration') {
				const listener = vi.fn();
				worker.addEventListener('message', listener);
				worker.dispatchEvent(
					new MessageEvent('message', {
						data: {
							id: 0,
							error: new Error('registration failed'),
						},
					}),
				);
				expect(listener).not.toHaveBeenCalled();
			} else if (failure !== 'timeout') worker[failure]?.();
			await vi.runAllTimersAsync();
			expect((await live)?.children?.[0]?.x).toEqual(expect.any(Number));
			expect(await skipped).toBeUndefined();
			expect(worker.terminate).toHaveBeenCalledOnce();
			expect(createLocal).toHaveBeenCalledOnce();
			const retry = solveFlowGraph(input('c'));
			await vi.runAllTimersAsync();
			expect((await retry)?.id).toBe('c');
			expect(TestTransport.workers).toHaveLength(1);
			expect(createLocal).toHaveBeenCalledOnce();
		},
	);

	it('does not retry unsupported layout requests or turn errors into coordinates', async () => {
		prepareFlowWorker();
		const failure = new Error('invalid graph');
		const rejected = expect(solveFlowGraph(input('a'))).rejects.toBe(
			failure,
		);
		const worker = TestTransport.workers[0]!;
		worker.reply(0);
		worker.reply(1, undefined, failure);
		await vi.advanceTimersByTimeAsync(1);
		await rejected;
		expect(createLocal).not.toHaveBeenCalled();
	});

	it('releases pending work without starting a fallback on plugin unload', async () => {
		prepareFlowWorker();
		const job = solveFlowGraph(input('a'));
		disposeFlowWorker();
		expect(await job).toBeUndefined();
		expect(TestTransport.workers[0]?.terminate).toHaveBeenCalledOnce();
		expect(createLocal).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('uses the local runtime for a cold small graph and discards a late result on unload', async () => {
		prepareLargeFlowWorker(42, 71, false);
		const job = solveFlowGraph(input('small'));
		expect(TestTransport.workers).toHaveLength(0);
		expect(createLocal).toHaveBeenCalledOnce();
		disposeFlowWorker();
		await vi.runAllTimersAsync();
		expect(await job).toBeUndefined();
	});

	it.each([
		[49, 1, false],
		[4, 81, false],
		[2, 1, true],
	] as const)(
		'stages a worker for %i nodes, %i edges, compound=%s',
		(nodes, edges, compound) => {
			prepareLargeFlowWorker(nodes, edges, compound);
			expect(TestTransport.workers).toHaveLength(1);
			expect(createLocal).not.toHaveBeenCalled();
		},
	);

	it('does not submit superseded requests', async () => {
		prepareFlowWorker();
		expect(await solveFlowGraph(input('old'), () => true)).toBeUndefined();
		expect(TestTransport.workers[0]?.requests).toHaveLength(1);
		expect(createLocal).not.toHaveBeenCalled();
	});

	it('interrupts a superseded large layout before sending the next one', async () => {
		let stale = false;
		const first = solveFlowGraph(largeInput(), () => stale);
		const previous = TestTransport.workers[0]!;
		previous.reply(0);
		stale = true;
		const next = solveFlowGraph(input('next'));
		expect(await first).toBeUndefined();
		expect(previous.terminate).toHaveBeenCalledOnce();
		expect(previous.requests).toHaveLength(2);
		const fresh = TestTransport.workers[1]!;
		fresh.reply(0);
		fresh.reply(1, { id: 'next' });
		await vi.advanceTimersByTimeAsync(1);
		expect((await next)?.id).toBe('next');
		expect(createLocal).not.toHaveBeenCalled();
	});

	it('keeps a shared worker alive while another view still needs its result', async () => {
		let stale = false;
		const old = solveFlowGraph(largeInput(), () => stale);
		const other = solveFlowGraph(input('other'));
		stale = true;
		const next = solveFlowGraph(input('next'));
		expect(TestTransport.workers).toHaveLength(1);
		const worker = TestTransport.workers[0]!;
		expect(worker.terminate).not.toHaveBeenCalled();
		worker.reply(0);
		worker.reply(1, { id: 'large' });
		worker.reply(2, { id: 'other' });
		worker.reply(3, { id: 'next' });
		await vi.advanceTimersByTimeAsync(1);
		expect(await old).toBeUndefined();
		expect((await other)?.id).toBe('other');
		expect((await next)?.id).toBe('next');
	});

	it('uses the local solver when construction is blocked and revokes its blob URL', async () => {
		const revoke = vi.spyOn(URL, 'revokeObjectURL');
		vi.stubGlobal(
			'Worker',
			class {
				constructor() {
					throw new Error('blocked');
				}
			},
		);
		primeFlowWorker();
		expect(createLocal).not.toHaveBeenCalled();
		const job = solveFlowGraph(input('fallback'));
		await vi.runAllTimersAsync();
		expect((await job)?.children?.[0]?.x).toEqual(expect.any(Number));
		expect(revoke).toHaveBeenCalledOnce();
		expect(createLocal).toHaveBeenCalledOnce();
	});
});
