import assert from 'node:assert/strict';
import { test } from 'vitest';
// eslint-disable-next-line no-restricted-imports -- Node build tooling has no TS aliases.
import { selectWebGL } from './webgl-only.mjs';

const example = `import { WebGPURenderer } from 'three/webgpu';
const view = new (useWebGPU ? WebGPURenderer : three.WebGLRenderer)(config);`;
test('keeps the WebGL constructor and its options', () => {
	assert.equal(
		selectWebGL(example)?.trim(),
		'const view = new three.WebGLRenderer(config);',
	);
});
test('leaves unknown builds and additional WebGPU uses alone', () => {
	assert.equal(
		selectWebGL(example.replace('useWebGPU', 'useOther')),
		undefined,
	);
	assert.equal(
		selectWebGL(example + ' export { WebGPURenderer };'),
		undefined,
	);
	assert.equal(selectWebGL("import * as THREE from 'three';"), undefined);
});
