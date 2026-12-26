import { forceManyBody } from 'd3-force';
import type { RepulsionRequest } from '@/layouts/force-repulsion';

const nodes: { index: number; x: number; y: number; vx: number; vy: number }[] =
	[];
const charge = forceManyBody();
let seed = 1;
// Same seeded jitter as D3's simulation for coincident nodes.
function random(): number {
	seed = (1664525 * seed + 1013904223) >>> 0;
	return seed / 4294967296;
}

// Each worker belongs to one initialized force. Size and settings are fixed.
self.onmessage = ({ data }: MessageEvent<RepulsionRequest>) => {
	const { buffer, strength, min, max } = data;
	const values = new Float64Array(buffer);
	if (!nodes.length) {
		for (let index = 0; index < values.length / 2; index++)
			nodes.push({ index, x: 0, y: 0, vx: 0, vy: 0 });
		charge.strength(strength).distanceMin(min).distanceMax(max);
		charge.initialize?.(nodes, random);
	}
	for (const node of nodes) {
		node.x = values[2 * node.index]!;
		node.y = values[2 * node.index + 1]!;
		node.vx = node.vy = 0;
	}
	// Normalize to alpha 1 so the receiver can use its current cooling state.
	charge(1);
	for (const node of nodes) {
		values[2 * node.index] = node.vx;
		values[2 * node.index + 1] = node.vy;
	}
	self.postMessage(buffer, { transfer: [buffer] });
};
