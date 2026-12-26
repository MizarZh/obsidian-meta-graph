import { forceManyBody, type Force, type SimulationNodeDatum } from 'd3-force';
import workerSource from '@/layouts/force-repulsion-source';

const WORKER_THRESHOLD = 1000;
const MAX_LAG_TICKS = 4;
const TIMEOUT_MS = 1000;

export interface RepulsionRequest {
	buffer: ArrayBuffer;
	strength: number;
	min: number;
	max: number;
}

export interface Repulsion<N extends SimulationNodeDatum> extends Force<
	N,
	undefined
> {
	dispose(): void;
	invalidate(): void;
	strength(): (node: N) => number;
	distanceMin(): number;
	distanceMax(): number;
}

function openWorker(): Worker | undefined {
	if (!workerSource || typeof Worker === 'undefined') return;
	try {
		const url = URL.createObjectURL(
			new Blob([workerSource], { type: 'text/javascript' }),
		);
		try {
			return new Worker(url);
		} finally {
			URL.revokeObjectURL(url);
		}
	} catch {
		// Some hosts forbid blob workers.
		return undefined;
	}
}

export function createRepulsion<N extends SimulationNodeDatum>(
	strength: number,
	min: number,
	max: number,
): Repulsion<N> {
	const local = forceManyBody<N>()
		.strength(strength)
		.distanceMin(min)
		.distanceMax(max);
	let nodes: N[] = [];
	let worker: Worker | undefined;
	let tick = 0;
	let pending: { tick: number; started: number } | undefined;
	let cached: Float64Array<ArrayBuffer> | undefined;
	let cachedTick = 0;
	let cachedStarted = 0;
	let spare: ArrayBuffer | undefined;
	let disposed = false;

	function close() {
		worker?.terminate();
		worker = undefined;
		pending = cached = spare = undefined;
	}

	function initialize(next: N[], random: () => number) {
		if (disposed) return;
		close();
		nodes = next;
		local.initialize?.(nodes, random);
		if (nodes.length < WORKER_THRESHOLD || !strength) return;
		const current = openWorker();
		if (!current) return;
		worker = current;
		current.onerror = current.onmessageerror = () => {
			if (worker === current) close();
		};
		current.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
			if (worker !== current || !pending) return;
			if (
				!(data instanceof ArrayBuffer) ||
				data.byteLength !== nodes.length * 16
			) {
				close();
				return;
			}
			spare = cached?.buffer;
			cached = new Float64Array(data);
			cachedTick = pending.tick;
			cachedStarted = pending.started;
			pending = undefined;
		};
	}

	function force(alpha: number) {
		if (disposed || !strength) return;
		if (!worker) return local(alpha);
		tick++;
		const now = performance.now();
		// One in-flight sample automatically follows worker throughput. Reuse
		// the last acceleration only briefly, then solve locally until caught up.
		if (pending && now - pending.started > TIMEOUT_MS) {
			close();
			return local(alpha);
		}
		if (!pending) {
			const buffer = spare ?? new ArrayBuffer(nodes.length * 16);
			spare = undefined;
			const values = new Float64Array(buffer);
			for (let i = 0; i < nodes.length; i++) {
				values[2 * i] = nodes[i]!.x ?? 0;
				values[2 * i + 1] = nodes[i]!.y ?? 0;
			}
			pending = { tick, started: now };
			try {
				worker.postMessage(
					{ buffer, strength, min, max } satisfies RepulsionRequest,
					[buffer],
				);
			} catch {
				close();
			}
		}
		if (
			!cached ||
			tick - cachedTick > MAX_LAG_TICKS ||
			now - cachedStarted > TIMEOUT_MS
		)
			return local(alpha);
		for (let i = 0; i < nodes.length; i++) {
			const node = nodes[i]!;
			node.vx = (node.vx ?? 0) + alpha * cached[2 * i]!;
			node.vy = (node.vy ?? 0) + alpha * cached[2 * i + 1]!;
		}
	}

	return Object.assign(force, {
		initialize,
		strength: () => () => strength,
		distanceMin: () => min,
		distanceMax: () => max,
		invalidate() {
			cached = undefined;
			if (pending) pending.tick = -Infinity;
		},
		dispose() {
			disposed = true;
			close();
			nodes = [];
		},
	});
}
