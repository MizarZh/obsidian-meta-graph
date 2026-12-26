import iterate from 'graphology-layout-forceatlas2/iterate.js';
import type { ForceAtlas2Settings } from 'graphology-layout-forceatlas2';

export interface AtlasRequest {
	options: ForceAtlas2Settings;
	nodes: Float32Array;
	edges: Float32Array;
	iterations: number;
}

self.onmessage = ({ data }: MessageEvent<AtlasRequest>) => {
	const { options, nodes, edges, iterations } = data;
	for (let i = 0; i < iterations; i++) iterate(options, nodes, edges);
	self.postMessage(nodes, { transfer: [nodes.buffer] });
};
