import { describe, expect, it, vi } from 'vitest';
import type { ElkNode } from 'elkjs/lib/elk-api.js';
import { FlowSolveCache } from '@/layouts/flow-solve-cache';

describe('Flow solve session cache', () => {
	it('distinguishes group membership, model order, measurements, edge direction and layout hints', async () => {
		const solve = vi.fn(async (node: ElkNode) => node);
		const cache = new FlowSolveCache(solve);
		const a = { id: 'a', width: 20 };
		const b = { id: 'b' };
		const input: ElkNode = {
			id: 'root',
			children: [{ id: 'g', children: [a, b] }],
			edges: [{ id: 'e', sources: ['a'], targets: ['b'] }],
		};
		const first = cache.run(input);
		a.width = 30;
		expect((await first)?.children?.[0]?.children?.[0]?.width).toBe(20);
		await cache.run(input);
		await cache.run(input);
		await cache.run({
			...input,
			children: [{ id: 'g', children: [b, a] }],
		});
		await cache.run({
			...input,
			children: [{ id: 'g', children: [a] }, b],
		});
		await cache.run({
			...input,
			edges: [{ id: 'e', sources: ['b'], targets: ['a'] }],
		});
		await cache.run({ ...input, layoutOptions: { 'elk.direction': 'UP' } });
		expect(solve).toHaveBeenCalledTimes(6);
	});

	it('evicts the least recently used solve and skips oversized results', async () => {
		const solve = vi.fn(async (node: ElkNode) =>
			node.id === 'large' ? { id: 'x'.repeat(4 * 1024 * 1024) } : node,
		);
		const cache = new FlowSolveCache(solve);
		for (const id of 'abcdefghaia') await cache.run({ id });
		expect(solve).toHaveBeenCalledTimes(9);
		await cache.run({ id: 'b' });
		expect(solve).toHaveBeenCalledTimes(10);
		await cache.run({ id: 'large' });
		await cache.run({ id: 'large' });
		await cache.run({ id: 'a' });
		expect(solve).toHaveBeenCalledTimes(12);
	});

	it('retries after errors and discards results abandoned by every view', async () => {
		const solve = vi
			.fn(async (node: ElkNode) => node)
			.mockRejectedValueOnce(new Error('failed'));
		const cache = new FlowSolveCache(solve);
		const input = { id: 'root' };
		await expect(cache.run(input)).rejects.toThrow('failed');
		let stale = false;
		const skipped = cache.run(input, () => stale);
		stale = true;
		expect(await skipped).toBeUndefined();
		expect(await cache.run(input)).toEqual(input);
		expect(solve).toHaveBeenCalledTimes(3);
	});
});
