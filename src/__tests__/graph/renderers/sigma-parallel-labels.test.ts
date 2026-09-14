import { describe, expect, it, vi } from 'vitest';
import { SigmaParallelEdgeLayer } from '@/graph/renderers/sigma/sigma-parallel-edge-layer';
import { createEdgeLabelDrawer } from '@/graph/renderers/sigma/sigma-label-rendering';
import { CanvasTextWidthCache } from '@/graph/renderers/sigma/canvas-text-metrics';

vi.mock('sigma', () => ({ default: class {} }));

describe('Sigma parallel label appearance', () => {
	it.each([0.5, 1, 4])('matches ordinary labels at font scale %s', (zoom) => {
		const calls: unknown[] = [];
		const fillRect = vi.fn();
		const canvas = {
			font: '',
			fillStyle: '',
			globalAlpha: 1,
			save() {},
			restore() {},
			translate(x: number, y: number) {
				calls.push(['position', x, y]);
			},
			rotate(angle: number) {
				calls.push(['angle', angle]);
			},
			measureText(text: string) {
				return { width: text.length * 5 };
			},
			fillText(
				this: CanvasRenderingContext2D,
				text: string,
				x: number,
				y: number,
			) {
				calls.push([
					text,
					x,
					y,
					this.font,
					this.fillStyle,
					this.globalAlpha,
				]);
			},
			fillRect,
		} as unknown as CanvasRenderingContext2D;
		const draw = createEdgeLabelDrawer(
			(size) => size * zoom,
			() => 0.7,
			new CanvasTextWidthCache(),
			() => 30,
		);
		type Args = Parameters<typeof draw>;
		const edge = {
			label: 'prerequisite',
			color: '#f00',
			size: 3,
		} as Args[1];
		const source = { x: 10, y: 0, size: 0 } as Args[2];
		const target = { x: 190, y: 0, size: 0 } as Args[3];
		const settings = {
			edgeLabelSize: 12,
			edgeLabelFont: 'sans-serif',
			edgeLabelWeight: 'bold',
			edgeLabelColor: { color: '#888' },
		} as Args[4];
		draw(canvas, edge, source, target, settings);
		const expected = [...calls];
		calls.length = 0;
		const layer = Object.assign(
			Object.create(SigmaParallelEdgeLayer.prototype),
			{
				context: canvas,
				drawEdgeLabel: draw,
				getGraph: () => ({
					getNodeAttributes: (id: string) =>
						id === 'a' ? source : target,
				}),
				sigma: { getSettings: () => settings },
			},
		) as { drawLabel(visible: unknown): void };
		layer.drawLabel({
			route: { points: [source, { x: 70, y: 0 }, target] },
			visual: { attributes: edge, source: 'a', target: 'b' },
			metrics: { nominalLineWidth: 3 },
		});
		expect(calls).toEqual(expected);
		expect(calls.at(-1)).toEqual(
			expect.arrayContaining([
				`bold ${12 * zoom}px sans-serif`,
				'#888',
				0.7,
			]),
		);
		expect(fillRect).not.toHaveBeenCalled();
	});
});
