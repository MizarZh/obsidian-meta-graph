import { describe, expect, it, vi } from 'vitest';
import { installPickingTextureReuse } from '@/graph/renderers/sigma/sigma-picking-textures';

function context() {
	return {
		canvas: new EventTarget(),
		FRAMEBUFFER: 0x8d40,
		TEXTURE_2D: 0x0de1,
		COLOR_BUFFER_BIT: 0x4000,
		bindFramebuffer: vi.fn(),
		bindTexture: vi.fn(),
		clear: vi.fn(),
		isContextLost: vi.fn(() => false),
	};
}

function setup() {
	const resize = new Set<() => void>();
	const allocate = vi.fn(() => ({}));
	const sigma = {
		width: 640,
		height: 480,
		pixelRatio: 1,
		webGLContexts: { nodes: context(), edges: context() },
		frameBuffers: { nodes: {}, edges: {} },
		textures: {} as Record<string, object>,
		on: (event: string, listener: () => void) => {
			if (event === 'resize') resize.add(listener);
		},
		off: (event: string, listener: () => void) => {
			if (event === 'resize') resize.delete(listener);
		},
		resetWebGLTexture: (layer: string): object => {
			sigma.textures[layer] = allocate();
			return sigma;
		},
	};
	const original = sigma.resetWebGLTexture;
	const dispose = installPickingTextureReuse(sigma as never);
	const reset = () => sigma.resetWebGLTexture('nodes');
	return { sigma, allocate, original, dispose, resize, reset };
}

describe('Sigma picking textures', () => {
	it('reuses and clears each layer independently', () => {
		const { sigma, allocate, reset } = setup();
		reset();
		const texture = sigma.textures.nodes;
		sigma.resetWebGLTexture('edges');
		expect(reset()).toBe(sigma);
		expect(allocate).toHaveBeenCalledTimes(2);
		const gl = sigma.webGLContexts.nodes;
		expect(gl.bindFramebuffer).toHaveBeenCalledWith(
			gl.FRAMEBUFFER,
			sigma.frameBuffers.nodes,
		);
		expect(gl.bindTexture).toHaveBeenCalledWith(gl.TEXTURE_2D, texture);
		expect(gl.clear).toHaveBeenCalledWith(gl.COLOR_BUFFER_BIT);
		expect(sigma.webGLContexts.edges.clear).not.toHaveBeenCalled();
	});

	it('reallocates once after resize or a change of dimensions, DPR or resources', () => {
		const { sigma, allocate, resize, reset } = setup();
		reset();
		for (const change of [
			() => resize.forEach((listener) => listener()),
			() => sigma.width++,
			() => sigma.height++,
			() => sigma.pixelRatio++,
			() => (sigma.frameBuffers.nodes = {}),
			() => (sigma.textures.nodes = {}),
			() => (sigma.webGLContexts.nodes = context()),
		]) {
			allocate.mockClear();
			change();
			reset();
			reset();
			expect(allocate).toHaveBeenCalledTimes(1);
		}
	});

	it.each(['webglcontextlost', 'webglcontextrestored'])(
		'invalidates cached textures on %s',
		(event) => {
			const { sigma, allocate, reset } = setup();
			reset();
			sigma.webGLContexts.nodes.canvas.dispatchEvent(new Event(event));
			reset();
			expect(allocate).toHaveBeenCalledTimes(2);
		},
	);

	it('never reuses a texture across a reported context loss', () => {
		const { sigma, allocate, reset } = setup();
		const gl = sigma.webGLContexts.nodes;
		reset();
		gl.isContextLost.mockReturnValue(true);
		reset();
		expect(gl.clear).not.toHaveBeenCalled();
		gl.isContextLost.mockReturnValue(false);
		allocate.mockClear();
		reset();
		expect(allocate).toHaveBeenCalledOnce();
	});

	it('restores the original method and removes the resize listener', () => {
		const { sigma, dispose, original, resize, reset } = setup();
		const remove = vi.spyOn(
			sigma.webGLContexts.nodes.canvas,
			'removeEventListener',
		);
		reset();
		dispose();
		expect(remove.mock.calls.map(([name]) => name).sort()).toEqual([
			'webglcontextlost',
			'webglcontextrestored',
		]);
		expect(sigma.resetWebGLTexture).toBe(original);
		expect(resize.size).toBe(0);
	});

	it('falls back to Sigma if the reuse path fails', () => {
		const { sigma, original, resize, reset, allocate } = setup();
		reset();
		sigma.webGLContexts.nodes.clear.mockImplementationOnce(() => {
			throw new Error('unavailable');
		});
		expect(reset()).toBe(sigma);
		expect(allocate).toHaveBeenCalledTimes(2);
		expect(sigma.resetWebGLTexture).toBe(original);
		expect(resize.size).toBe(0);
	});

	it('safely skips an incompatible Sigma instance', () => {
		const sigma = {};
		installPickingTextureReuse(sigma as never)();
		expect(sigma).not.toHaveProperty('resetWebGLTexture');
	});
});
