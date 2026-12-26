/** Only capped radii depend on camera ratio. Track the raw size when the
 * reducer processes a node, including graph/style updates outside zoom. */
export class SigmaSizeIndex {
	private readonly sizes = new Map<string, number>();
	private readonly buckets = new Map<number, Set<string>>();

	update(id: string, size: number | undefined): void {
		const previous = this.sizes.get(id);
		if (previous === size) return;
		if (previous !== undefined) {
			const bucket = this.buckets.get(previous);
			bucket?.delete(id);
			if (!bucket?.size) this.buckets.delete(previous);
		}
		if (size === undefined) {
			this.sizes.delete(id);
			return;
		}
		this.sizes.set(id, size);
		let bucket = this.buckets.get(size);
		if (!bucket) this.buckets.set(size, (bucket = new Set()));
		bucket.add(id);
	}

	affected(minRatio: number, selected?: string, active?: string): string[] {
		const ids: string[] = [];
		if (minRatio >= 1) return ids;
		for (const [size, bucket] of this.buckets) {
			if (size / minRatio > Math.max(12, size))
				for (const id of bucket) ids.push(id);
		}
		// Emphasis adds fixed screen pixels, even below the cap.
		for (const id of [selected, active === selected ? undefined : active]) {
			if (id === undefined) continue;
			const size = this.sizes.get(id);
			if (size !== undefined && size / minRatio <= Math.max(12, size))
				ids.push(id);
		}
		return ids;
	}
}
