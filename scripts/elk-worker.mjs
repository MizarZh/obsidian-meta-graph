import { createHash } from 'node:crypto';

// Build-time adapter for elkjs 0.11.1, lib/elk-worker.min.js. The identifiers
// below are private to this exact distribution. A different artifact always
// uses upstream ELK unchanged. Check the readable lib/elk-worker.js beside it
// before adapting a new release.
const supportedSource =
	'458fbe927f19d11d8d054e34b7587011b9a4d1ecbdfb688b60e491fbdfb2a8d7';

// This function is embedded in the worker and must be self-contained.
// ELK visits the east ports top down, then the west ports bottom up. In
// that circular order two chords cross iff their endpoints interleave.
// Rank earlier ends with a Fenwick tree instead of constructing Java
// sublists, iterators, and boxed indices for each port on each sweep.
function countSimpleLayerCrossings(left, right, east, west, positions) {
	const ports = [];
	let count = 0;
	for (const layer of [left, right]) {
		const forward = layer === left;
		const side = forward ? east : west;
		for (let i = 0; i < layer.length; i++) {
			const node = layer[forward ? i : layer.length - 1 - i];
			if (!node.i) return -1; // LNode.portSidesCached
			let seenWest = false;
			// LNode.ports.array
			for (const port of node.j.c) {
				// Only contiguous east then west runs have the same order
				// as the cached views returned by getPortSideView.
				if (port.j === west) seenWest = true;
				else if (port.j !== east || seenWest) return -1;
				if (port.j !== side) continue;
				if (port.g.c.length + port.e.c.length !== 1) return -1;
				// Keep ELK's shared portPositions indexed by LPort.id.
				positions[port.p] = ports.length;
				ports.push(port);
			}
		}
		if (forward) count = ports.length;
	}
	if (ports.length !== 2 * count) return -1;
	const tree = new Uint32Array(count + 1);
	let crossings = 0;
	for (let i = 0; i < count; i++) {
		const port = ports[i];
		const edge = port.g.c[0] || port.e.c[0];
		const end = edge.c === port ? edge.d : edge.c; // source, target
		const pos = positions[end.p];
		// A same-layer edge or an endpoint outside this pair needs ELK.
		if (pos < count || ports[pos] !== end) return -1;
		const rank = pos - count + 1;
		for (let j = rank - 1; j > 0; j -= j & -j) crossings += tree[j];
		for (let j = rank; j <= count; j += j & -j) tree[j]++;
	}
	return crossings;
}

export function prepareElkWorker(source) {
	if (createHash('sha256').update(source).digest('hex') !== supportedSource)
		return undefined;

	// SplineEdgeRouter.process resets successingEdge (k) but retains
	// every previous graph through edgeToSegmentMap (b). Both are HashMaps.
	const reset = 'a.j.c.length=0;a.a.c.length=0;hjb(a.k);';
	// CrossingsCounter.countCrossingsBetweenLayers. Keep the original
	// implementation for all pairs rejected by the fast path.
	const counter = 'function CIc(a,b,c){';
	return source.replace(reset, reset + 'hjb(a.b);').replace(
		counter,
		() => `${countSimpleLayerCrossings.toString()}
				${counter}
				mmd();
				const simple = countSimpleLayerCrossings(b,c,Tld,lmd,a.d);
				if (simple >= 0) return simple;
			`,
	);
}
