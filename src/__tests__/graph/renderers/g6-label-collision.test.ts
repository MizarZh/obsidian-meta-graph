import type { RuntimeContext } from '@antv/g6';
import { describe, expect, it, vi } from 'vitest';
import { G6LabelCollision } from '@/graph/renderers/g6/g6-label-collision';

function fixture() {
	let zoom = 1;
	let origin = 0;
	const positions = new Map([
		['A', 70],
		['B', 110],
		['C', 190],
	]);
	const labels = new Map(
		[...positions].map(([id, x]) => {
			let offset = 0;
			const text = { style: { visibility: 'visible' } };
			const background = { style: { visibility: 'visible' } };
			return [
				id,
				{
					text,
					background,
					forEach: (fn: (shape: typeof text) => void) =>
						[text, background].forEach(fn),
					translate: vi.fn((dx: number) => {
						offset += dx;
					}),
					getBounds: () => ({
						min: [x + offset - 30 / zoom, 10],
						max: [x + offset + 30 / zoom, 20],
					}),
				},
			];
		}),
	);
	const context = {
		graph: {
			getSize: () => [200, 100],
			getZoom: () => zoom,
			getCanvasByViewport: () => [origin, 0],
		},
		element: {
			getElement: (id: string) => ({
				isVisible: () => true,
				getPosition: () => [positions.get(id), 10],
				getShape: () => labels.get(id),
			}),
		},
	} as unknown as RuntimeContext;
	const collision = new G6LabelCollision();
	const layout = (priority?: string[], boxes?: Set<string>) =>
		collision.layout(context, new Set(positions.keys()), priority, boxes);
	return {
		context,
		labels,
		layout,
		collision,
		viewport: (z: number, x: number) => {
			zoom = z;
			origin = x;
		},
	};
}

describe('G6 label collision', () => {
	it('remeasures only affected owners and reuses empty screen cells after a pan', () => {
		const { context, labels, collision, viewport } = fixture();
		const first = vi.spyOn(labels.get('A')!, 'getBounds');
		const second = vi.spyOn(labels.get('B')!, 'getBounds');
		const run = () =>
			collision.layout(
				context,
				new Set(['A', 'B']),
				[],
				undefined,
				undefined,
				true,
			);
		run();
		collision.invalidateOwner('B');
		run();
		expect(first).toHaveBeenCalledOnce();
		expect(second).toHaveBeenCalledTimes(2);
		viewport(1, 500);
		run();
		expect(labels.get('A')!.text.style.visibility).toBe('hidden');
		viewport(1, 0);
		run();
		expect(labels.get('A')!.text.style.visibility).toBe('visible');
		expect(first).toHaveBeenCalledOnce();
	});
	it('keeps the same placement for a touching label after inverse translation', () => {
		const anchor = 112.999999;
		let x = anchor;
		const label = {
			getBounds: () => ({ min: [x, 45], max: [x + 60, 55] }),
			translate: (dx: number) => {
				x += dx + 0.000005;
			},
		};
		const context = {
			graph: {
				getSize: () => [200, 100],
				getZoom: () => 1,
				getCanvasByViewport: () => [0, 0],
			},
			element: {
				getElement: () => ({
					attributes: { size: 20 },
					getPosition: () => [100, 50],
					getShape: () => label,
					isVisible: () => true,
				}),
			},
		} as unknown as RuntimeContext;
		const collision = new G6LabelCollision();
		collision.layout(context, new Set(['a']));
		expect(x).toBeCloseTo(115);
		collision.reset('a');
		collision.invalidateBounds();
		collision.layout(context, new Set(['a']));
		expect(x).toBeCloseTo(115);
		collision.reset('a');
		x = 120;
		collision.layout(context, new Set(['a']));
		expect(x).toBe(120);
	});

	it.each([
		['right edge', 170, 0],
		['unlabelled neighbor', 100, 135],
	] as const)(
		'flips a right label to the left at a %s',
		(_case, x, obstacle) => {
			const label = {
				getBounds: () => ({ min: [x + 15, 45], max: [x + 75, 55] }),
				translate: vi.fn(),
			};
			const getElement = vi.fn((id: string) => ({
				attributes: { size: 20 },
				getPosition: () => [id === 'node' ? x : obstacle, 50],
				getShape: () => label,
				isVisible: () => true,
			}));
			const context = {
				graph: {
					getSize: () => [200, 100],
					getZoom: () => 1,
					getCanvasByViewport: () => [0, 0],
				},
				element: { getElement },
			} as unknown as RuntimeContext;
			new G6LabelCollision().layout(
				context,
				new Set(['node']),
				[],
				undefined,
				new Set(['node', 'other']),
			);
			expect(getElement).toHaveBeenCalledTimes(2);
			expect(label.translate).toHaveBeenCalledWith(-90, 0);
		},
	);

	it('promotes interaction targets, releases overlaps on zoom and excludes Flow text boxes', () => {
		const { labels, layout, viewport } = fixture();
		layout();
		expect(labels.get('B')!.text.style.visibility).toBe('hidden');
		layout(['B']);
		expect(labels.get('A')!.background.style.visibility).toBe('hidden');
		expect(labels.get('B')!.text.style.visibility).toBe('visible');
		viewport(2, 40);
		layout();
		expect(labels.get('A')!.background.style.visibility).toBe('visible');
		expect(labels.get('B')!.text.style.visibility).toBe('visible');
		viewport(1, 0);
		layout();
		layout([], new Set(['B']));
		expect(labels.get('B')!.text.style.visibility).toBe('visible');
	});

	it('keeps titles inside the viewport without drift and restores offsets on pan or disable', () => {
		const { labels, layout, viewport, collision } = fixture();
		const label = labels.get('C')!;
		layout();
		expect(label.getBounds().max[0]).toBe(196);
		layout();
		expect(label.translate).toHaveBeenCalledOnce();
		viewport(1, 50);
		layout();
		expect(label.getBounds().max[0]).toBe(220);
		viewport(1, 0);
		layout();
		collision.clear();
		expect(label.getBounds().max[0]).toBe(220);
		expect(labels.get('B')!.text.style.visibility).toBe('visible');
	});
});
