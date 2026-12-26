import type { MetaGraphDocument, WorkspaceState } from '@/core/types';
import { serializeMetaGraphState } from '@/workspace/meta-graph-model';

const TRANSIENT_KEYS = new Set<keyof WorkspaceState>([
	'selectedNodeId',
	'selectedEdgeId',
	'selectedGroupId',
	'hoveredNodeId',
	// Index refresh results are absent from both document and session data.
	// Pruning a file or a group override also changes charts, which must save.
	'projection',
	'availableFolders',
	'availableTags',
	'availableDomains',
	'layoutRevision',
]);

export function isWorkspaceInteractionOnlyChange(
	next: WorkspaceState,
	previous: WorkspaceState,
): boolean {
	if (next === previous) return false;
	const keys = new Set([
		...Object.keys(previous),
		...Object.keys(next),
	] as Array<keyof WorkspaceState>);
	for (const key of keys) {
		if (TRANSIENT_KEYS.has(key) || next[key] === previous[key]) continue;
		// A refresh can rebind these mirrors to the same persisted chart.
		if (
			(key === 'curated' || key === 'grouping') &&
			next.charts === previous.charts
		) {
			const active = next.charts.find(
				(chart) => chart.id === next.activeChartId,
			);
			if (active && next[key] === active[key]) continue;
		}
		return false;
	}
	return true;
}

interface AutoSaveTimers {
	setTimeout(
		handler: () => void,
		timeout: number,
	): ReturnType<typeof setTimeout>;
	clearTimeout(handle: ReturnType<typeof setTimeout>): void;
}

export class WorkspaceAutoSave<DocumentType = MetaGraphDocument> {
	private timer: ReturnType<typeof setTimeout> | undefined;
	private pendingState: WorkspaceState | undefined;
	private lastSavedFingerprint = '';
	private inFlight: Promise<void> | undefined;

	constructor(
		private readonly onSave: (document: DocumentType) => Promise<void>,
		private readonly delayMs = 350,
		private readonly timers: AutoSaveTimers = window,
		private readonly serialize: (
			state: WorkspaceState,
		) => DocumentType = serializeMetaGraphState as unknown as (
			state: WorkspaceState,
		) => DocumentType,
		private readonly onError: (error: unknown) => void = () => undefined,
	) {}

	initialize(state: WorkspaceState): void {
		this.lastSavedFingerprint = this.fingerprint(this.serialize(state));
	}

	schedule(state: WorkspaceState): void {
		this.pendingState = state;
		this.clearTimer();
		this.timer = this.timers.setTimeout(() => {
			this.timer = undefined;
			// The active writer drains pending edits and owns its error report.
			if (!this.inFlight) void this.flush().catch(this.onError);
		}, this.delayMs);
	}

	flush(): Promise<void> {
		this.clearTimer();
		if (this.inFlight) return this.inFlight.then(() => this.flush());
		if (!this.pendingState) return Promise.resolve();
		const task = this.savePending();
		this.inFlight = task;
		const clearInFlight = (): void => {
			if (this.inFlight === task) this.inFlight = undefined;
		};
		void task.then(clearInFlight, clearInFlight);
		return task;
	}

	private clearTimer(): void {
		if (this.timer !== undefined) {
			this.timers.clearTimeout(this.timer);
			this.timer = undefined;
		}
	}

	private async savePending(): Promise<void> {
		while (this.pendingState) {
			const state = this.pendingState;
			this.pendingState = undefined;
			this.clearTimer();
			try {
				const document = this.serialize(state);
				const fingerprint = this.fingerprint(document);
				if (fingerprint !== this.lastSavedFingerprint) {
					await this.onSave(document);
					this.lastSavedFingerprint = fingerprint;
				}
			} catch (error) {
				// A newer edit takes precedence over the failed snapshot.
				if (!this.pendingState) {
					this.pendingState = state;
				} else if (this.timer === undefined) {
					// Only rearm a newer edit whose debounce already expired.
					this.schedule(this.pendingState);
				}
				throw error;
			}
		}
	}

	private fingerprint(document: DocumentType): string {
		return JSON.stringify(document);
	}
}
