import { describe, expect, it } from 'vitest';
import {
	placeStyleEditor,
	placeStyleEditorInWorkspace,
} from '@/ui/filter/style-editor-position';

describe('floating style editor placement', () => {
	it.each([180, 320, 720])(
		'uses natural content height %s without blank space',
		(height) => {
			const result = placeStyleEditor(
				{ left: 20, right: 540, top: 850 },
				1500,
				900,
				height,
			);
			expect(result.height).toBe(height);
			expect(result.top + result.height).toBe(888);
		},
	);
	it('aligns a short editor to its card when content fits below it', () => {
		expect(
			placeStyleEditor(
				{ left: 20, right: 540, top: 350 },
				1500,
				900,
				240,
			),
		).toMatchObject({ top: 350, height: 240 });
	});
	it('limits oversized content to the workspace height', () => {
		expect(
			placeStyleEditor(
				{ left: 20, right: 540, top: 850 },
				1500,
				900,
				1200,
			),
		).toMatchObject({ top: 12, height: 876 });
	});
	it.each([1, 1.25, 0.8])(
		'keeps an 8px local gap in an offset workspace at scale %s',
		(scale) => {
			const result = placeStyleEditorInWorkspace(
				{
					left: 400 + 20 * scale,
					right: 400 + 540 * scale,
					top: 80 + 50 * scale,
				},
				{
					left: 400,
					top: 80,
					width: 1500 * scale,
					height: 900 * scale,
				},
				1500,
				900,
				640,
			);
			expect(result.left).toBeCloseTo(548);
			expect(result.top).toBeCloseTo(50);
			expect(result.width).toBe(440);
		},
	);
	it('opens to the right of the panel at a stable top', () => {
		expect(
			placeStyleEditor({ left: 20, right: 540, top: 50 }, 1500, 900, 640),
		).toEqual({ left: 548, top: 50, width: 440, height: 640 });
	});
	it.each([350, 650, 850])(
		'keeps the same bottom and height for lower cards at %s',
		(top) => {
			const result = placeStyleEditor(
				{ left: 30, right: 530, top },
				1500,
				900,
				640,
			);
			expect(result.height).toBe(640);
			expect(result.top + result.height).toBe(888);
		},
	);
	it('flips left when the right side has no room', () => {
		expect(
			placeStyleEditor(
				{ left: 800, right: 1320, top: 50 },
				1400,
				900,
				640,
			).left,
		).toBe(352);
	});
	it('stays inside narrow and short windows', () => {
		const result = placeStyleEditor(
			{ left: 20, right: 300, top: 400 },
			360,
			480,
		);
		expect(result).toEqual({ left: 12, top: 12, width: 336, height: 456 });
	});
	it('shifts upward instead of compressing beside a lower card', () => {
		expect(
			placeStyleEditor(
				{ left: 30, right: 530, top: 350 },
				1500,
				900,
				640,
			),
		).toEqual({ left: 538, top: 248, width: 440, height: 640 });
	});
});
