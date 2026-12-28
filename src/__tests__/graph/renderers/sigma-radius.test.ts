import { describe, expect, it } from 'vitest';
import { getPlanarNodeRadius } from '@/graph/renderers/planar-viewport-scale';
import {
	SigmaLabelOccupancy,
	getViewportNodeLabelBox,
} from '@/graph/renderers/sigma/sigma-label-geometry';
import { reduceSigmaNode } from '@/graph/renderers/sigma/sigma-hover-policy';
import type { RuntimeNodeAttributes } from '@/graph/model/graphology-adapter';
import type { GraphPalette } from '@/graph/styles/graph-styles';

describe('Sigma node display geometry', () => {
	it('caps ordinary zoom while preserving large styles and scaling down emphasis', () => {
		expect(getPlanarNodeRadius(7, 100)).toBe(7);
		expect(getPlanarNodeRadius(7, 400)).toBe(12);
		expect(getPlanarNodeRadius(18, 400)).toBe(18);
		expect(getPlanarNodeRadius(7, 25, 'selected')).toBe(2.5);
		expect(getPlanarNodeRadius(7, 400, 'hovered')).toBe(14);
	});
	it('converts capped radii back to Sigma data units including muted nodes', () => {
		const node = { size: 7, color: '#abcdef' } as RuntimeNodeAttributes;
		const palette = {
			selected: '#abcdef',
			mutedNode: '#888888',
		} as GraphPalette;
		const state = {
			hoveredNeighborhood: new Set(['a']),
			forceLabels: false,
			sizeRatio: 0.25,
			activeHoverNodeId: 'a',
		};
		expect(reduceSigmaNode('a', node, state, palette).size).toBe(14 / 4);
		expect(reduceSigmaNode('b', node, state, palette).size).toBe(12 / 4);
		expect(
			reduceSigmaNode(
				'a',
				node,
				{ ...state, selectedNodeId: 'a' },
				palette,
			).size,
		).toBe(15 / 4);
	});
	it('indexes overlapping nodes once per frame and exempts only the anchor or Flow', () => {
		let scans = 0;
		const grid = new SigmaLabelOccupancy((index) => {
			scans++;
			index.reserveNode('a', 60, 10, 8);
			index.reserveNode('b', 70, 10, 8);
		});
		const box = { x: 66, y: 5, width: 20, height: 10 };
		expect(grid.place(box, 'a')).toBe(false);
		expect(grid.place(box, 'b')).toBe(false);
		expect(grid.place(box, 'a', false)).toBe(true);
		expect(grid.place(box, 'a', false)).toBe(false);
		expect(scans).toBe(1);
		grid.clear();
		expect(grid.place({ ...box, x: 69 }, 'b')).toBe(true);
		expect(scans).toBe(2);
	});
	it('rejects partial overlaps across cell boundaries and resets for the next frame', () => {
		const occupancy = new SigmaLabelOccupancy();
		const first = { x: 60, y: -2, width: 120, height: 20 };
		expect(occupancy.place(first)).toBe(true);
		expect(occupancy.place({ ...first, x: 175, y: 12 })).toBe(false);
		expect(occupancy.place({ ...first, x: 180 })).toBe(true);
		occupancy.clear();
		expect(occupancy.place(first)).toBe(true);
	});
});

describe('Sigma labels at canvas edges', () => {
	it('flips to the inside before reserving space and shifts both text and background', () => {
		const box = getViewportNodeLabelBox(
			{ x: 298, y: 2, size: 7 },
			80,
			20,
			5,
			'auto',
			5,
			300,
			200,
		);
		expect(box.textAlign).toBe('right');
		expect(box.x + 80).toBeLessThan(298);
		expect(box.y).toBe(4);
		expect(box.textY).toBe(14);
		const occupancy = new SigmaLabelOccupancy();
		expect(occupancy.place({ ...box, width: 80, height: 20 })).toBe(true);
		expect(occupancy.place({ x: 220, y: 10, width: 12, height: 18 })).toBe(
			false,
		);
	});
	it('does not pull an offscreen node label back into view', () => {
		const box = getViewportNodeLabelBox(
			{ x: 301, y: 50, size: 7 },
			80,
			20,
			5,
			'right',
			5,
			300,
			200,
		);
		expect(box.x).toBeGreaterThan(300);
	});
});

it('forces only local or pinned neighbors, never muted, trace or ordinary emphasis nodes', () => {
	const data = {
		label: '邻居',
		color: '#123',
		size: 6,
	} as RuntimeNodeAttributes;
	const palette = { mutedNode: '#888' } as GraphPalette;
	const state = {
		hoveredNeighborhood: new Set(['a', 'b']),
		activeHoverNodeId: 'a',
		forceLabels: false,
	};
	const neighbor = (extra: Partial<Parameters<typeof reduceSigmaNode>[2]>) =>
		reduceSigmaNode('b', data, { ...state, ...extra }, palette);
	expect(neighbor({})).toMatchObject({
		forceLabel: true,
		focusLabel: true,
		label: '邻居',
	});
	expect(neighbor({ localHover: false, pinnedNodeId: 'a' }).focusLabel).toBe(
		true,
	);
	expect(neighbor({ localHover: false }).forceLabel).toBe(false);
	expect(neighbor({ traceActive: true }).forceLabel).toBe(false);
	expect(neighbor({ activeHoverNodeId: undefined }).forceLabel).toBe(false);
	expect(
		neighbor({ forceLabels: true, activeHoverNodeId: undefined }),
	).toMatchObject({ forceLabel: true, focusLabel: false });
	expect(reduceSigmaNode('c', data, state, palette)).toMatchObject({
		forceLabel: false,
		label: null,
	});
});
