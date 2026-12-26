import { afterEach, describe, expect, it, vi } from 'vitest';
import { createKnowledgeIndex } from '@/core/knowledge-index';
import { WorkspaceRefreshCoordinator } from '@/workspace/controller/workspace-refresh-coordinator';
import { WorkspaceStore } from '@/workspace/controller/workspace-store';
import { WorkspaceIndexService } from '@/workspace/services/workspace-index-service';
import { createWorkspaceState } from '@/workspace/state/workspace-state';

function setup() {
	vi.useFakeTimers();
	vi.stubGlobal('window', {
		setTimeout,
		clearTimeout,
		requestAnimationFrame: (callback: () => void) =>
			window.setTimeout(callback, 16),
		cancelAnimationFrame: clearTimeout,
	});
	const service = new WorkspaceIndexService({} as never);
	const snapshot = {
		index: createKnowledgeIndex(),
		unresolvedLinks: [],
		metadataSources: [],
		availableFolders: [],
		availableTags: [],
		availableDomains: [],
	};
	const read = vi.spyOn(service, 'read').mockResolvedValue(snapshot);
	const store = new WorkspaceStore(createWorkspaceState(100));
	const coordinator = new WorkspaceRefreshCoordinator(service, store, false);
	coordinator.initialize();
	return { coordinator, read, service, store, snapshot };
}

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('workspace initial refresh', () => {
	it('projects on the first frame, batching mount changes and debouncing later events', async () => {
		const { coordinator, read, service, store } = setup();
		const initial = store.snapshot.layoutRevision;
		coordinator.schedule(true);
		service.invalidate();
		await vi.advanceTimersByTimeAsync(16);
		expect(store.snapshot.projection).toBeDefined();
		expect(store.snapshot.layoutRevision).toBe(initial + 1);
		service.invalidate();
		service.invalidate();
		await vi.advanceTimersByTimeAsync(299);
		expect(read).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(read).toHaveBeenCalledTimes(2);
		expect(store.snapshot.layoutRevision).toBe(initial + 1);
	});

	it('drops invalidated reads and carries layout intent to the next successful refresh', async () => {
		const { coordinator, read, service, store, snapshot } = setup();
		const initial = store.snapshot.layoutRevision;
		const emit = vi.spyOn(store, 'emit');
		const pending = coordinator.refresh(true);
		service.invalidate();
		read.mockResolvedValue({ ...snapshot, availableFolders: ['new'] });
		await pending;
		expect(emit).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(300);
		expect(emit).toHaveBeenCalledTimes(1);
		expect(store.snapshot.availableFolders).toEqual(['new']);
		expect(store.snapshot.layoutRevision).toBe(initial + 1);
	});

	it('cancels the first frame and ignores reads completing after disposal', async () => {
		const { coordinator, store, read } = setup();
		const emit = vi.spyOn(store, 'emit');
		const pending = coordinator.refresh();
		coordinator.dispose();
		await pending;
		await vi.advanceTimersByTimeAsync(500);
		expect(read).toHaveBeenCalledTimes(1);
		expect(emit).not.toHaveBeenCalled();
	});
});
