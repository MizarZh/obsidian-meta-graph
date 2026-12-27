import type Sigma from 'sigma';
import type {
	RuntimeNodeAttributes,
	RuntimeEdgeAttributes,
} from '@/graph/model/graphology-adapter';

type Renderer = Sigma<RuntimeNodeAttributes, RuntimeEdgeAttributes>;
type Context = WebGLRenderingContext | WebGL2RenderingContext;

// Sigma 3.0.3 has no public hook between clearing the screen and drawing IDs.
interface PickingLayers {
	width: number;
	height: number;
	pixelRatio: number;
	webGLContexts: Record<string, Context>;
	frameBuffers: Record<string, WebGLFramebuffer>;
	textures: Record<string, WebGLTexture>;
	resetWebGLTexture: (this: Renderer, id: string) => Renderer;
}

interface Attachment {
	gl: Context;
	buffer: WebGLFramebuffer;
	texture: WebGLTexture;
	width: number;
	height: number;
	pixelRatio: number;
}

/** Sigma owns allocation, attachment and deletion. Only replace the redundant
 * reset of a known, still attached picking texture on this renderer. */
export function installPickingTextureReuse(sigma: Renderer): () => void {
	const layers = sigma as unknown as PickingLayers;
	const allocate = layers.resetWebGLTexture;
	if (
		typeof allocate !== 'function' ||
		!layers.webGLContexts ||
		!layers.frameBuffers ||
		!layers.textures ||
		typeof sigma.on !== 'function' ||
		typeof sigma.off !== 'function'
	)
		return () => {};

	const attached = new Map<string, Attachment>();
	function forget(id: string) {
		const entry = attached.get(id);
		if (!entry) return;
		const { canvas } = entry.gl;
		canvas.removeEventListener('webglcontextlost', invalidate);
		canvas.removeEventListener('webglcontextrestored', invalidate);
		attached.delete(id);
	}
	function invalidate() {
		for (const id of attached.keys()) forget(id);
	}

	function reset(id: string): Renderer {
		if (id !== 'nodes' && id !== 'edges') return allocate.call(sigma, id);
		const { width, height, pixelRatio } = layers;
		const gl = layers.webGLContexts[id];
		const buffer = layers.frameBuffers[id];
		if (
			!gl ||
			!buffer ||
			typeof gl.canvas?.addEventListener !== 'function' ||
			typeof gl.canvas.removeEventListener !== 'function' ||
			!(width > 0 && height > 0 && pixelRatio > 0) ||
			typeof gl.isContextLost !== 'function' ||
			gl.isContextLost()
		) {
			forget(id);
			return allocate.call(sigma, id);
		}

		const prev = attached.get(id);
		if (
			prev &&
			prev.gl === gl &&
			prev.buffer === buffer &&
			prev.texture === layers.textures[id] &&
			prev.width === width &&
			prev.height === height &&
			prev.pixelRatio === pixelRatio
		) {
			try {
				// Sigma clears the default framebuffer only. Clear stale IDs
				// even on empty frames and leave both bindings as Sigma does.
				gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
				gl.bindTexture(gl.TEXTURE_2D, prev.texture);
				gl.clear(gl.COLOR_BUFFER_BIT);
				return sigma;
			} catch {
				dispose();
				return allocate.call(sigma, id);
			}
		}

		forget(id);
		const result = allocate.call(sigma, id);
		const texture = layers.textures[id];
		if (texture) {
			attached.set(id, {
				gl,
				buffer,
				texture,
				width,
				height,
				pixelRatio,
			});
			gl.canvas.addEventListener('webglcontextlost', invalidate);
			gl.canvas.addEventListener('webglcontextrestored', invalidate);
		}
		return result;
	}

	function dispose() {
		if (layers.resetWebGLTexture === reset)
			layers.resetWebGLTexture = allocate;
		sigma.off('resize', invalidate);
		invalidate();
	}
	// Even resize(true) at the same size deletes the texture without
	// removing its JS reference from Sigma's textures table.
	sigma.on('resize', invalidate);
	layers.resetWebGLTexture = reset;
	return dispose;
}
