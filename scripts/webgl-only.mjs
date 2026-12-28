import { readFile } from 'node:fs/promises';

// 3d-force-graph does not forward useWebGPU. Only specialize its current
// renderer dependency. Leave other Three.js imports and upstream files intact.
export function selectWebGL(source) {
	const dependency = "import { WebGPURenderer } from 'three/webgpu';";
	const choice = '(useWebGPU ? WebGPURenderer : three.WebGLRenderer)';
	if (!source.includes(dependency) || !source.includes(choice)) return;
	const result = source
		.replace(dependency, '')
		.replace(choice, 'three.WebGLRenderer');
	if (!result.includes('WebGPURenderer')) return result;
}

export const webglOnly = {
	name: 'webgl-only',
	setup(build) {
		build.onLoad(
			{
				filter: /[\\/]three-render-objects[\\/]dist[\\/]three-render-objects\.mjs$/,
			},
			async ({ path }) => {
				const source = await readFile(path, 'utf8');
				const contents = selectWebGL(source);
				if (contents) return { contents, loader: 'js' };
				return {
					contents: source,
					loader: 'js',
					warnings: [
						{
							text: 'Unrecognized three-render-objects version. Keeping the upstream renderer selection.',
						},
					],
				};
			},
		);
	},
};
