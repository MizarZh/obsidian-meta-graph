import { afterAll, describe, expect, it, vi } from 'vitest';
import type { NodeDisplayData, RenderParams } from 'sigma/types';
import { createNormalizationFunction } from 'sigma/utils';
import type { PlanarEdgeRoute, PlanarPoint } from '@/layouts/planar-geometry';
import { createRoutedEdgeProgram } from '@/graph/renderers/sigma/routed-edge-program';

vi.hoisted(() => {
	vi.stubGlobal('WebGLRenderingContext', class {});
	vi.stubGlobal('WebGL2RenderingContext', class {});
});
afterAll(() => {
	vi.unstubAllGlobals();
});

type Program = ReturnType<typeof createRoutedEdgeProgram>;
type Bounds = Parameters<typeof createNormalizationFunction>[0];
const bounds: Bounds = { x: [0, 100], y: [0, 100] };
const route: PlanarEdgeRoute = {
	id: 'edge',
	source: 'A',
	target: 'B',
	parallelRouteOwner: 'layout',
	start: { x: 0, y: 0 },
	commands: [
		{ kind: 'line', to: { x: 0, y: 30 } },
		{ kind: 'line', to: { x: 60, y: 30 } },
		{ kind: 'line', to: { x: 60, y: 100 } },
		{ kind: 'line', to: { x: 100, y: 100 } },
	],
	arrowSegment: 1,
	labelSegment: 2,
};
const edge = {
	type: 'routed',
	size: 2,
	color: '#123456',
	label: 'Next',
	hidden: false,
	forceLabel: true,
	zIndex: 0,
	layoutRoute: route,
	strokeType: 'line',
	arrowType: 'arrow',
};
const source: NodeDisplayData = {
	x: 0,
	y: 0,
	size: 4,
	color: '#000',
	type: 'circle',
	highlighted: false,
	hidden: false,
	forceLabel: false,
	label: 'A',
	zIndex: 0,
};
const target = { ...source, x: 1, y: 1, label: 'B' };
const frame = {} as RenderParams;

function recorder() {
	const process = vi.fn<InstanceType<Program>['process']>();
	const reallocate = vi.fn<(capacity: number) => void>();
	const render = vi.fn();
	const kill = vi.fn();
	class Capture {
		drawLabel = undefined;
		process = process;
		reallocate = reallocate;
		render = render;
		kill = kill;
	}
	return { Capture, process, reallocate, render, kill };
}

function setup() {
	const line = recorder();
	const arrow = recorder();
	const Routed = createRoutedEdgeProgram({
		line: line.Capture,
		arrow: arrow.Capture,
	});
	const sigma = {
		getBBox: () => bounds,
		getCustomBBox: vi.fn<() => Bounds | null>(() => null),
		graphToViewport: ({ x, y }: PlanarPoint) => ({
			x: x * 2,
			y: 200 - y * 2,
		}),
		scaleSize: (size: number) => size * 2,
	};
	const program = new Routed(
		{} as WebGLRenderingContext,
		null,
		sigma as unknown as ConstructorParameters<Program>[2],
	);
	return { line, arrow, program, sigma };
}

describe('Sigma routed edge program', () => {
	it('shares a picking ID across stroke and internal arrow, then reuses buffers until disposal', () => {
		const { line, arrow, program } = setup();
		program.reallocate(1);
		program.process(37, 0, source, target, edge);
		program.render(frame);
		expect(line.reallocate).toHaveBeenCalledWith(3);
		expect(arrow.reallocate).toHaveBeenCalledWith(1);
		expect(
			line.process.mock.calls.map(([id, offset]) => [id, offset]),
		).toEqual([
			[37, 0],
			[37, 1],
			[37, 2],
		]);
		const normalize = createNormalizationFunction(bounds);
		const [a, b, c] = route.commands.map(({ to }) => ({
			...normalize(to),
			size: 0.01,
			hidden: false,
		}));
		expect(line.process).toHaveBeenNthCalledWith(1, 37, 0, source, a, edge);
		expect(arrow.process).toHaveBeenCalledWith(37, 0, a, b, edge);
		expect(line.process).toHaveBeenNthCalledWith(2, 37, 1, b, c, edge);
		expect(line.process).toHaveBeenNthCalledWith(3, 37, 2, c, target, edge);
		program.render(frame);
		expect(line.process).toHaveBeenCalledTimes(3);
		expect(arrow.process).toHaveBeenCalledTimes(1);
		program.kill();
		program.render(frame);
		expect(line.kill).toHaveBeenCalledTimes(1);
		expect(arrow.kill).toHaveBeenCalledTimes(1);
		expect(line.render).toHaveBeenCalledTimes(2);
	});

	it('draws one label along its requested viewport segment and skips empty labels', () => {
		const { program } = setup();
		const defaultDrawEdgeLabel = vi.fn();
		const draw = program.drawLabel!;
		const settings = { defaultDrawEdgeLabel } as unknown as Parameters<
			typeof draw
		>[4];
		const context = {} as CanvasRenderingContext2D;
		const empty = { ...edge, label: '' };
		draw(context, empty, source, target, settings);
		draw(context, edge, source, target, settings);
		expect(defaultDrawEdgeLabel).toHaveBeenCalledTimes(1);
		expect(defaultDrawEdgeLabel).toHaveBeenCalledWith(
			context,
			edge,
			expect.objectContaining({ x: 120, y: 140, size: 0.02 }),
			expect.objectContaining({ x: 120, y: 0, size: 0.02 }),
			settings,
		);
	});

	it('reallocates on visibility changes and repaints only the updated logical slot on hover', () => {
		const { line, arrow, program } = setup();
		const second = {
			...edge,
			arrowType: undefined,
			layoutRoute: { ...route, id: 'other', arrowSegment: undefined },
		};
		const hidden = { ...edge, hidden: true };
		program.reallocate(2);
		program.process(7, 0, source, target, hidden);
		program.process(9, 1, source, target, second);
		program.render(frame);
		expect(line.process.mock.calls.map(([id]) => id)).toEqual([9, 9, 9, 9]);
		expect(arrow.process).not.toHaveBeenCalled();
		program.process(7, 0, source, target, edge);
		program.render(frame);
		expect(line.reallocate.mock.calls).toEqual([[4], [7]]);
		expect(arrow.process).toHaveBeenCalledTimes(1);
		line.process.mockClear();
		const hovered = { ...second, size: 4, color: '#abcdef' };
		program.process(9, 1, source, target, hovered);
		program.render(frame);
		expect(
			line.process.mock.calls.map(([id, offset, , , data]) => [
				id,
				offset,
				data.size,
				data.color,
			]),
		).toEqual([3, 4, 5, 6].map((offset) => [9, offset, 4, '#abcdef']));
		expect(line.reallocate).toHaveBeenCalledTimes(2);
		expect(arrow.process).toHaveBeenCalledTimes(1);
		program.process(7, 0, source, target, hidden);
		program.render(frame);
		expect(arrow.reallocate).toHaveBeenLastCalledWith(0);
		expect(line.reallocate).toHaveBeenLastCalledWith(4);
	});

	it('normalizes interior points again when a complete refresh switches to custom bounds', () => {
		const { line, program, sigma } = setup();
		const custom: Bounds = { x: [-100, 300], y: [-100, 100] };
		for (const box of [null, custom]) {
			sigma.getCustomBBox.mockReturnValue(box);
			const normalize = createNormalizationFunction(box ?? bounds);
			program.reallocate(1);
			program.process(
				17,
				0,
				{ ...source, ...normalize(route.start) },
				{ ...target, ...normalize(route.commands.at(-1)!.to) },
				edge,
			);
			line.process.mockClear();
			program.render(frame);
			expect(line.process.mock.calls[0]![3]).toMatchObject(
				normalize(route.commands[0]!.to),
			);
		}
	});
});
