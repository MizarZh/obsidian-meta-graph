import { describe, expect, it } from 'vitest';
import { styleEditorConnector } from '@/ui/filter/style-editor-connector';

describe('style editor connector', () => {
	const card = { left: 20, right: 440, top: 700, bottom: 760 };
	it('connects a lower card to the shifted editor header', () => {
		expect(
			styleEditorConnector(card, {
				left: 448,
				right: 888,
				top: 200,
				bottom: 800,
			}),
		).toEqual({
			path: 'M 440 730 H 444 V 232 H 448',
			arrow: '448,232 442,228 442,236',
		});
	});
	it('reverses the arrow when the editor opens to the left', () => {
		expect(
			styleEditorConnector(
				{ left: 900, right: 1100, top: 200, bottom: 264 },
				{ left: 452, right: 892, top: 200, bottom: 600 },
			),
		).toEqual({
			path: 'M 900 232 H 896 V 232 H 892',
			arrow: '892,232 898,228 898,236',
		});
	});
	it('omits the connector when narrow-screen panels overlap', () => {
		expect(
			styleEditorConnector(card, {
				left: 12,
				right: 440,
				top: 200,
				bottom: 600,
			}),
		).toBeUndefined();
	});
});
