import { describe, expect, it, vi } from 'vitest';
import { deferredProgram } from '@/graph/renderers/sigma/deferred-program';
import type { RenderParams } from 'sigma/types';

describe('deferred Sigma programs', () => {
	it('waits for real items, reuses the program across empty frames and frees it exactly once', () => {
		const constructed = vi.fn();
		const allocated = vi.fn();
		const render = vi.fn();
		const kill = vi.fn();
		const process = vi.fn();
		const label = vi.fn();
		const hover = vi.fn();
		class Program {
			constructor(readonly context: string) {
				constructed(context);
			}
			process(index: number, data: string) {
				process(this.context, index, data);
			}
			reallocate = allocated;
			render = render;
			kill = kill;
			drawLabel = label;
			drawHover = hover;
		}
		const Lazy = deferredProgram(Program);
		const nodes = new Lazy('nodes');
		const hovers = new Lazy('hover');
		const frame = {} as RenderParams;
		nodes.reallocate(0);
		hovers.reallocate(0);
		nodes.render(frame);
		expect(nodes.drawLabel).toBeUndefined();
		expect(constructed).not.toHaveBeenCalled();
		expect(render).not.toHaveBeenCalled();
		nodes.reallocate(2);
		nodes.process(1, 'a');
		nodes.render(frame);
		nodes.reallocate(0);
		nodes.reallocate(3);
		expect(constructed.mock.calls).toEqual([['nodes']]);
		expect(allocated.mock.calls).toEqual([[2], [0], [3]]);
		expect(process).toHaveBeenCalledWith('nodes', 1, 'a');
		expect(nodes.drawLabel).toBe(label);
		expect(nodes.drawHover).toBe(hover);
		expect(render).toHaveBeenCalledWith(frame);
		hovers.kill();
		nodes.kill();
		nodes.kill();
		expect(kill).toHaveBeenCalledOnce();
	});
});
