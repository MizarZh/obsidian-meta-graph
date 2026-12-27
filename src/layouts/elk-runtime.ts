import type { MetaGraphChart } from '@/core/types';
import ELK, { type ELK as ElkEngine, type ElkNode } from 'elkjs/lib/elk-api.js';
import * as backend from 'elkjs/lib/elk-worker.min.js';

import { FlowSolveCache } from '@/layouts/flow-solve-cache';

const solves = new FlowSolveCache(runFlowGraph);

interface FlowWorker {
	elk: ElkEngine;
	cancel: AbortController;
	pending: Set<{ large: boolean; isStale?: () => boolean }>;
	started: boolean;
	idle?: number;
	startup?: number;
}

let active: FlowWorker | undefined;
let unavailable = false;
let local: ElkEngine | undefined;

function needsWorker(nodes: number, edges: number, compound: boolean): boolean {
	return nodes > 48 || edges > 80 || compound;
}

/**
 * Only after parsing an actual Flow document. Use existing chart hints before
 * the index/projection and UI mount, never scan folders just to estimate size.
 * After idle teardown a cache hit must not bring the worker back to life.
 */
export function prepareOpeningFlow(chart?: MetaGraphChart): void {
	if (
		chart?.type !== 'flow' ||
		chart.layout?.flowLayout === 'stable-layered' ||
		active ||
		solves.hasResults
	)
		return;
	const { query } = chart;
	const estimate =
		chart.source === 'curated'
			? chart.curated.files.length
			: query.showIsolatedNodes && !query.roots.length
				? query.maxNodes
				: 0;
	prepareLargeFlowWorker(estimate, 0, chart.grouping.groups.length > 0);
}

// On a direct open, booting a second JS runtime can cost more than a small
// flat solve. Prefer an already prepared worker at every size.
export function prepareLargeFlowWorker(
	nodes: number,
	edges: number,
	compound: boolean,
): void {
	if (!solves.hasResults && needsWorker(nodes, edges, compound))
		prepareFlowWorker();
}

function release(session: FlowWorker): void {
	if (active !== session) return;
	active = undefined;
	window.clearTimeout(session.startup);
	window.clearTimeout(session.idle);
	session.elk.terminateWorker();
	session.cancel.abort();
}

function releaseWhenIdle(session: FlowWorker): void {
	if (active === session && !session.pending.size) {
		session.idle = window.setTimeout(() => release(session), 60_000);
	}
}

/** Start ELK alongside workspace setup, before node measurements are ready. */
export function prepareFlowWorker(): void {
	if (
		active ||
		unavailable ||
		typeof Worker === 'undefined' ||
		!backend.workerSource
	)
		return;
	let worker: Worker | undefined;
	try {
		const url = URL.createObjectURL(
			new Blob([backend.workerSource()], { type: 'text/javascript' }),
		);
		try {
			worker = new Worker(url, { name: 'Meta Graph • ELK' });
		} finally {
			URL.revokeObjectURL(url);
		}
		const transport = worker;
		const session: FlowWorker = {
			elk: new ELK({
				algorithms: ['layered'],
				workerFactory: () => transport,
			}),
			cancel: new AbortController(),
			pending: new Set(),
			started: false,
		};
		active = session;
		const fail = (event?: Event) => {
			if (active !== session) return;
			event?.preventDefault();
			unavailable = true;
			release(session);
		};
		worker.onerror = worker.onmessageerror = fail;
		// ELK acknowledges registration before running layouts. Bound startup
		// failures without imposing a time limit on large, valid solves.
		session.startup = window.setTimeout(fail, 8000);
		worker.addEventListener(
			'message',
			(event: MessageEvent<{ error?: unknown }>) => {
				if (event.data?.error) {
					// elkjs does not forward registration failures to layout().
					event.stopImmediatePropagation();
					fail();
				} else {
					window.clearTimeout(session.startup);
				}
			},
			{ once: true, capture: true },
		);
		releaseWhenIdle(session);
	} catch {
		worker?.terminate();
		active = undefined;
		unavailable = true;
	}
}

/** A hovered or keyboard-focused Flow entry provides a short head start for
 * ELK's lazy layered initialization. Never enqueue a warmup on the main thread
 * or behind real work. No document data or result enters the layout cache. */
export function primeFlowWorker(): void {
	prepareFlowWorker();
	const session = active;
	if (!session || session.started) return;
	session.started = true;
	void session.elk
		.layout({
			id: 'root',
			layoutOptions: {
				'elk.algorithm': 'layered',
				'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
			},
			children: [
				{ id: 'a', width: 120, height: 44 },
				{ id: 'b', width: 120, height: 44 },
			],
			edges: [{ id: 'ab', sources: ['a'], targets: ['b'] }],
		})
		.catch(() => {
			// Warmup is optional. A real layout reports its own errors.
		});
}

export function disposeFlowWorker(): void {
	solves.clear();
	if (active) release(active);
	unavailable = false;
	local = undefined;
}

export function solveFlowGraph(
	graph: ElkNode,
	isStale?: () => boolean,
	force = false,
): Promise<ElkNode | undefined> {
	return solves.run(graph, isStale, force);
}

async function runFlowGraph(
	graph: ElkNode,
	isStale?: () => boolean,
): Promise<ElkNode | undefined> {
	if (isStale?.()) return;
	const large = needsWorker(
		graph.children?.length ?? 0,
		graph.edges?.length ?? 0,
		graph.children?.some((child) => !!child.children?.length) ?? false,
	);
	// ELK processes messages serially. Don't make a newly selected chart
	// wait for a discarded large solve, or cancel work owned by another view.
	if (active?.pending.size) {
		const jobs = [...active.pending];
		if (
			jobs.some((job) => job.large) &&
			jobs.every((job) => job.isStale?.())
		) {
			release(active);
			prepareFlowWorker();
		}
	}
	if (large && !active) prepareFlowWorker();
	const session = active;
	if (session) {
		// The ELK API rejects invalid layouts but leaves promises pending on
		// transport failure. Unblock all views if the worker dies or unloads.
		const signal = session.cancel.signal;
		let cancel: () => void;
		const cancelled = new Promise<undefined>((resolve) => {
			cancel = () => resolve(undefined);
			signal.addEventListener('abort', cancel, { once: true });
		});
		window.clearTimeout(session.idle);
		session.started = true;
		const job = { large, isStale };
		session.pending.add(job);
		try {
			const result = await Promise.race([
				session.elk.layout(graph),
				cancelled,
			]);
			if (isStale?.() || (signal.aborted && !unavailable)) return;
			if (result) return result;
		} finally {
			signal.removeEventListener('abort', cancel!);
			session.pending.delete(job);
			releaseWhenIdle(session);
		}
	}
	local ??= new ELK({
		algorithms: ['layered'],
		workerFactory: () => new backend.Worker(),
	});
	const solver = local;
	const result = await solver.layout(graph);
	if (solver !== local || isStale?.()) return;
	return result;
}
