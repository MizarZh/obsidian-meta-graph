import { describe, expect, it, vi } from 'vitest';
import { wrapFlowLabel } from '@/graph/label-text';
import { createG6NodeStyle } from '@/graph/renderers/g6/g6-styles';
import { SigmaLabelOccupancy } from '@/graph/renderers/sigma/sigma-label-geometry';
import { CanvasTextWidthCache } from '@/graph/renderers/sigma/canvas-text-metrics';
import {
	createNodeLabelDrawer,
	createNodeHoverDrawer,
} from '@/graph/renderers/sigma/sigma-label-rendering';

const label = '牛顿运动定律与能量守恒定律';
const node = {
	label,
	flowLabel: true,
	x: 100,
	y: 100,
	size: 7,
	color: '#123',
	hidden: false,
	highlighted: false,
	forceLabel: true,
	zIndex: 0,
	type: 'circle' as const,
	path: 'A.md',
	folder: '',
	domains: [],
	tags: [],
};
const measure = (text: string) => Array.from(text).length * 10;

function createLabelContext() {
	return {
		globalAlpha: 0,
		canvas: { style: { width: '300px', height: '200px' } },
		save: vi.fn(),
		restore: vi.fn(),
		fillText: vi.fn(),
		measureText: vi.fn(() => ({ width: 80 })),
		beginPath: vi.fn(),
		fill: vi.fn(),
		moveTo: vi.fn(),
		lineTo: vi.fn(),
		quadraticCurveTo: vi.fn(),
		closePath: vi.fn(),
	};
}

describe('Flow circle labels', () => {
	it('uses measured width with a nine-em threshold and keeps both phrases', () => {
		expect(wrapFlowLabel('一二三四五六七八九', measure, 10)).toEqual([
			'一二三四五六七八九',
		]);
		expect(wrapFlowLabel(label, measure, 10)).toEqual([
			'牛顿运动定律',
			'与能量守恒定律',
		]);
		expect(wrapFlowLabel('Energy transfer', measure, 10)).toEqual([
			'Energy',
			'transfer',
		]);
		expect(wrapFlowLabel(label.repeat(4), measure, 10).join('')).toBe(
			label.repeat(4),
		);
	});
	it('sets explicit G6 lines only for unlimited Flow labels', () => {
		expect(createG6NodeStyle(node)).toMatchObject({
			labelText: '牛顿运动定律\n与能量守恒定律',
			labelMaxLines: 2,
		});
		expect(createG6NodeStyle({ ...node, flowLabel: false }).labelText).toBe(
			label,
		);
		expect(
			createG6NodeStyle(node, undefined, true, {
				labelWordWrap: true,
				labelMaxWidth: 70,
			}).labelText,
		).toBe(label);
	});
	it('avoids nodes for automatic Flow labels while preserving explicit, forced and disabled placement', () => {
		let avoid = true;
		let position: 'right' | 'auto' = 'right';
		const grid = new SigmaLabelOccupancy((index) =>
			index.reserveNode('neighbor', 130, 100, 7),
		);
		const draw = createNodeLabelDrawer(
			(size) => size,
			() => 1,
			() => position,
			() => 1,
			() => '#000',
			() => '#fff',
			() => 'normal',
			new CanvasTextWidthCache(),
			undefined,
			undefined,
			grid,
			() => avoid,
		);
		const ctx = {
			canvas: { style: { width: '300px', height: '200px' } },
			save: vi.fn(),
			restore: vi.fn(),
			fillText: vi.fn(),
			measureText: vi.fn(() => ({ width: 700 })),
			beginPath: vi.fn(),
			fill: vi.fn(),
			moveTo: vi.fn(),
			lineTo: vi.fn(),
			quadraticCurveTo: vi.fn(),
			closePath: vi.fn(),
		};
		const render = (forceLabel = false, flowLabel = false, x = 100) =>
			draw(
				ctx as unknown as CanvasRenderingContext2D,
				{ ...node, forceLabel, flowLabel, x },
				{
					labelFont: 'Arial',
					labelSize: 10,
					labelWeight: 'normal',
				} as Parameters<typeof draw>[2],
			);
		render();
		expect(ctx.fillText).toHaveBeenLastCalledWith(label, 88, 100);
		render(true);
		expect(ctx.fillText).toHaveBeenLastCalledWith(label, 112, 100);
		render(false, true);
		expect(ctx.fillText).toHaveBeenLastCalledWith(label, 112, 100);
		position = 'auto';
		grid.clear();
		render(false, true);
		expect(ctx.fillText).toHaveBeenLastCalledWith(label, 88, 100);
		grid.clear();
		// Near the right edge, left is blocked by the neighbor. Use the top.
		render(false, true, 215);
		expect(ctx.fillText).toHaveBeenLastCalledWith(label, 215, 80);
		render(true, true);
		expect(ctx.fillText).toHaveBeenLastCalledWith(label, 112, 100);
		avoid = false;
		render(false, true);
		expect(ctx.fillText).toHaveBeenLastCalledWith(label, 112, 100);
		expect(ctx.fillText).toHaveBeenCalledTimes(7);
	});
	it('keeps only focused labels readable beyond the zoom fade, respecting trace opacity', () => {
		const draw = createNodeHoverDrawer(
			(size) => size,
			() => 0,
			() => 'right',
			() => 1,
			() => '#000',
			() => '#fff',
			() => 'normal',
			new CanvasTextWidthCache(),
		);
		const ctx = createLabelContext();
		const render = (highlighted: boolean, opacity = 1, hidden = false) => {
			const data = {
				...node,
				flowLabel: false,
				highlighted,
				opacity,
				hidden,
			};
			draw(ctx as unknown as CanvasRenderingContext2D, data, {
				labelFont: 'Arial',
				labelSize: 10,
				labelWeight: 'normal',
			} as Parameters<typeof draw>[2]);
		};
		render(false);
		render(true, 0);
		render(true, 1, true);
		expect(ctx.measureText).not.toHaveBeenCalled();
		render(true);
		expect(ctx.globalAlpha).toBe(1);
		render(true, 0.18);
		expect(ctx.globalAlpha).toBe(0.18);
		expect(ctx.fillText).toHaveBeenCalledTimes(2);
	});
	it('skips faded labels before measuring and culls only fully offscreen boxes', () => {
		let opacity = 0;
		const draw = createNodeLabelDrawer(
			(size) => size,
			() => opacity,
			() => 'right',
			() => 1,
			() => '#000',
			() => '#fff',
			() => 'normal',
			new CanvasTextWidthCache(),
		);
		const ctx = createLabelContext();
		const render = (x: number) =>
			draw(
				ctx as unknown as CanvasRenderingContext2D,
				{ ...node, x, flowLabel: false },
				{
					labelFont: 'Arial',
					labelSize: 10,
					labelWeight: 'normal',
				} as Parameters<typeof draw>[2],
			);
		render(100);
		expect(ctx.measureText).not.toHaveBeenCalled();
		opacity = 1;
		render(-500);
		expect(ctx.fillText).not.toHaveBeenCalled();
		render(-40);
		expect(ctx.fillText).toHaveBeenCalledOnce();
	});
	it.each([createNodeLabelDrawer, createNodeHoverDrawer])(
		'draws regular and hover lines 1.2em apart',
		(factory) => {
			const draw = factory(
				(size) => size,
				() => 1,
				() => 'right',
				() => 1,
				() => '#000',
				() => '#fff',
				() => 'normal',
				new CanvasTextWidthCache(),
			);
			const ctx = {
				save: vi.fn(),
				restore: vi.fn(),
				fillText: vi.fn<CanvasRenderingContext2D['fillText']>(),
				measureText: (text: string) => ({ width: measure(text) * 10 }),
				beginPath: vi.fn(),
				fill: vi.fn(),
				moveTo: vi.fn(),
				lineTo: vi.fn(),
				quadraticCurveTo: vi.fn(),
				closePath: vi.fn(),
			};
			const settings = {
				labelFont: 'Arial',
				labelSize: 10,
				labelWeight: 'normal',
			} as Parameters<typeof draw>[2];
			draw(ctx as unknown as CanvasRenderingContext2D, node, settings);
			expect(ctx.fillText.mock.calls.map((call) => call[0])).toEqual([
				'牛顿运动定律',
				'与能量守恒定律',
			]);
			expect(ctx.fillText.mock.calls.map((call) => call[2])).toEqual([
				94, 106,
			]);
		},
	);
});

it('keeps focused names at zero opacity, trying alternate sides before allowing overlap', () => {
	const grid = new SigmaLabelOccupancy((index) =>
		index.reserveNode('neighbor', 130, 100, 7),
	);
	const ctx = createLabelContext();
	const draw = createNodeLabelDrawer(
		(s) => s,
		() => 0,
		() => 'right',
		() => 1,
		() => '#000',
		() => '#fff',
		() => 'normal',
		new CanvasTextWidthCache(),
		undefined,
		undefined,
		grid,
	);
	const render = (focusLabel: boolean, hidden = false) => {
		const data = {
			...node,
			key: 'anchor',
			label: '焦点',
			focusLabel,
			highlighted: true,
			hidden,
		};
		draw(ctx as unknown as CanvasRenderingContext2D, data, {
			labelFont: 'Arial',
			labelSize: 10,
			labelWeight: 'normal',
		} as Parameters<typeof draw>[2]);
	};
	render(false);
	render(true, true);
	expect(ctx.fillText).not.toHaveBeenCalled();
	render(true);
	expect(ctx.fillText).toHaveBeenLastCalledWith('焦点', 88, 100);
	expect(grid.highlightedPlacements.get('anchor')?.side).toBe('left');
	grid.clear();
	expect(grid.highlightedPlacements.size).toBe(0);
	grid.place({ x: 0, y: 0, width: 300, height: 200 }, undefined, false);
	render(true);
	expect(ctx.fillText).toHaveBeenCalledTimes(2);
});
