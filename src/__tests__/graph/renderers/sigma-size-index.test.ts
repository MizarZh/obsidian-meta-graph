import { expect, it } from 'vitest';
import { SigmaSizeIndex } from '@/graph/renderers/sigma/sigma-size-index';

it('only refreshes capped and emphasized nodes across zoom thresholds', () => {
	const index = new SigmaSizeIndex();
	index.update('small', 4);
	index.update('mid', 6);
	index.update('big', 15);
	expect(index.affected(1, 'small')).toEqual([]);
	expect(index.affected(0.5)).toEqual(['big']);
	expect(index.affected(0.45, 'small', 'small').sort()).toEqual([
		'big',
		'mid',
		'small',
	]);
	expect(index.affected(0.5, 'big', 'mid').sort()).toEqual(['big', 'mid']);
	index.update('big', 3);
	index.update('mid', undefined);
	expect(index.affected(0.45, 'mid')).toEqual([]);
	expect(index.affected(0.2).sort()).toEqual(['big', 'small']);
});
