import type { ElkNode } from 'elkjs/lib/elk-api.js';

type Stale = () => boolean;
type Solve = (graph: ElkNode, isStale: Stale) => Promise<ElkNode | undefined>;

interface Pending {
	views: Set<Stale>;
	result: Promise<string | undefined>;
}

// At most 8 MiB of UTF-16 payload across keys and results. Running requests
// belong to their callers and are removed on settlement, including errors.
const maxChars = 4 * 1024 * 1024;
const maxEntries = 8;

export class FlowSolveCache {
	private readonly completed = new Map<string, string>();
	private readonly pending = new Map<string, Pending>();
	private generation = 0;
	private chars = 0;

	constructor(private readonly solve: Solve) {}

	get hasResults(): boolean {
		return this.completed.size > 0;
	}

	clear(): void {
		this.generation++;
		this.completed.clear();
		this.pending.clear();
		this.chars = 0;
	}

	async run(
		graph: ElkNode,
		isStale: Stale = () => false,
		force = false,
	): Promise<ElkNode | undefined> {
		if (isStale()) return;
		// Flow builds plain ELK JSON. Preserve array order, nested groups,
		// measurements, interactive hints and options exactly as submitted.
		const key = JSON.stringify(graph);
		const cached = this.completed.get(key);
		if (cached !== undefined) {
			this.remove(key, cached);
			if (!force) {
				this.store(key, cached);
				return JSON.parse(cached) as ElkNode;
			}
		}

		const generation = this.generation;
		let job = force ? undefined : this.pending.get(key);
		if (!job) {
			const views = new Set([isStale]);
			const abandoned = () => {
				if (generation !== this.generation) return true;
				for (const stale of views) if (!stale()) return false;
				// A worker may now be terminated. Don't let a new view join
				// this request before its cancellation promise settles.
				if (this.pending.get(key)?.views === views)
					this.pending.delete(key);
				return true;
			};
			const result = this.solve(JSON.parse(key) as ElkNode, abandoned)
				.then((layout) => {
					if (!layout || abandoned()) return;
					const encoded = JSON.stringify(layout);
					// A forced solve replaces the entry without cancelling
					// existing consumers or allowing a late write over it.
					if (this.pending.get(key)?.views === views)
						this.store(key, encoded);
					return encoded;
				})
				.finally(() => {
					if (this.pending.get(key)?.views === views)
						this.pending.delete(key);
				});
			job = { views, result };
			this.pending.set(key, job);
		} else job.views.add(isStale);

		const encoded = await job.result;
		// Circular groups adjust the first pass before submitting a second.
		if (encoded && generation === this.generation && !isStale())
			return JSON.parse(encoded) as ElkNode;
		return undefined;
	}

	private remove(key: string, value: string): void {
		this.completed.delete(key);
		this.chars -= key.length + value.length;
	}

	private store(key: string, value: string): void {
		const size = key.length + value.length;
		if (size > maxChars) return;
		for (const [oldKey, oldValue] of this.completed) {
			if (
				this.chars + size <= maxChars &&
				this.completed.size < maxEntries
			)
				break;
			this.remove(oldKey, oldValue);
		}
		this.completed.set(key, value);
		this.chars += size;
	}
}
