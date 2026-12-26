import { describe, expect, it } from 'vitest';
import { resolveThreeLabelPixelRatio } from '@/graph/renderers/renderer-labels';

import { resolveThreeLabelStyle } from '@/graph/renderers/renderer-label-style';

describe('3D renderer labels', () => {
	it.each(['#fff', '#FFFFFF', 'rgb(255, 255, 255)'])(
		'uses the light label theme for %s even on transparent exports',
		(background) => {
			const palette = {
				labelThemeBackground: background,
				background: 'transparent',
				node: '#444',
				edge: '#666',
				selected: '#777',
				label: '#111',
				labelBackground: '#eee',
				mutedNode: '#333',
				mutedEdge: '#555',
			};
			const theme = {
				labelLightTextColor: '#123',
				labelLightBackgroundColor: '#fff',
				labelLightBackgroundOpacity: 0.4,
				labelDarkTextColor: '#eee',
				labelDarkBackgroundColor: '#000',
				labelDarkBackgroundOpacity: 0,
			};
			expect(resolveThreeLabelStyle(palette, theme)).toEqual({
				textColor: '#123',
				backgroundColor: 'rgba(255, 255, 255, 0.4)',
			});
			expect(
				resolveThreeLabelStyle(
					{ ...palette, labelThemeBackground: '#202020' },
					theme,
				),
			).toEqual({ textColor: '#eee', backgroundColor: 'transparent' });
		},
	);
	it('preserves the existing device ratio for standard clarity', () => {
		expect(resolveThreeLabelPixelRatio('standard', 1)).toBe(1);
		expect(resolveThreeLabelPixelRatio('standard', 2)).toBe(2);
		expect(resolveThreeLabelPixelRatio('standard', 3)).toBe(2);
	});

	it('uses higher fixed texture ratios for clearer labels', () => {
		expect(resolveThreeLabelPixelRatio('high', 1)).toBe(3);
		expect(resolveThreeLabelPixelRatio('ultra', 1)).toBe(4);
	});
});
