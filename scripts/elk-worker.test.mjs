import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
// eslint-disable-next-line no-restricted-imports -- This is Node build tooling.
import { prepareElkWorker } from './elk-worker.mjs';

const original = readFileSync(
	createRequire(import.meta.url).resolve('elkjs/lib/elk-worker.min.js'),
	'utf8',
);

// Run the real worker protocol with its own globals, including the worker's
// mutable algorithm registry. Preserve the same registry between solves.
function engine(source) {
	const context = createContext({
		postMessage(message) {
			context.reply = message;
		},
		resets: [],
		counts: [],
	});
	context.self = context;
	runInContext(source, context);
	function send(command) {
		context.reply = undefined;
		context.request = JSON.stringify(command);
		runInContext(
			'self.onmessage({data: JSON.parse(self.request)})',
			context,
		);
		if (context.reply.error) throw context.reply.error;
		return context.reply.data;
	}
	send({ cmd: 'register', algorithms: ['layered'] });
	return {
		resets: context.resets,
		counts: context.counts,
		count: context.countSimpleLayerCrossings,
		layout(graph) {
			return JSON.parse(JSON.stringify(send({ cmd: 'layout', graph })));
		},
	};
}

function graph(routing, direction, grouped = false) {
	const nodes = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({
		id,
		width: 72 + 8 * i,
		height: 44,
	}));
	return {
		id: 'root',
		layoutOptions: {
			'elk.algorithm': 'layered',
			'elk.edgeRouting': routing,
			'elk.direction': direction,
			'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
			'elk.layered.edgeRouting.splines.mode': 'CONSERVATIVE',
		},
		children: grouped
			? [{ id: 'group', children: nodes.slice(0, 2) }, ...nodes.slice(2)]
			: nodes,
		edges: ['ab', 'ad', 'ad', 'bc', 'bd', 'ce', 'de', 'ec', 'cf'].map(
			([source, target], i) => ({
				id: 'edge' + i,
				sources: [source],
				targets: [target],
			}),
		),
	};
}

describe('embedded ELK worker', () => {
	it('declines a different elkjs artifact even if its markers still match', () => {
		expect(prepareElkWorker(original + '\n')).toBeUndefined();
	});

	it('preserves the complete layout across routing styles, cycles, parallel edges and groups', () => {
		const source = prepareElkWorker(original);
		expect(source).toBeDefined();
		const upstream = engine(original);
		const optimized = engine(
			source.replace(
				'if (simple >= 0)',
				'self.counts.push(simple); if (simple >= 0)',
			),
		);
		for (const input of [
			graph('ORTHOGONAL', 'RIGHT'),
			graph('POLYLINE', 'DOWN'),
			graph('SPLINES', 'LEFT'),
			graph('ORTHOGONAL', 'UP', true),
			graph('SPLINES', 'RIGHT', true),
		]) {
			expect(optimized.layout(input)).toEqual(upstream.layout(input));
		}
		expect(optimized.counts.some((n) => n >= 0)).toBe(true);
	});

	it('rejects stale positions, same-layer edges and shared ports between simple pairs', () => {
		const { count } = engine(prepareElkWorker(original));
		// Mirror the pinned LPort and LNode fields used by the adapter.
		const port = (p, j) => ({ p, j, g: { c: [] }, e: { c: [] } });
		const node = (...ports) => ({ i: true, j: { c: ports } });
		function connect(c, d) {
			const edge = { c, d };
			c.g.c.push(edge);
			d.e.c.push(edge);
		}
		const [a, b, c, d, e, f, g, h] = Array.from({ length: 8 }, (_, i) =>
			port(i, i % 2 ? 'W' : 'E'),
		);
		connect(a, d);
		connect(b, c); // Reversed edge.
		const left = [node(a), node(c)];
		const middle = [node(e, b), node(g, d)];
		const positions = [];
		const crossings = (l, r) => count(l, r, 'E', 'W', positions);
		expect(crossings(left, middle)).toBe(1);
		expect(positions).toEqual([0, 3, 1, 2]);
		// b has a valid index from the first pair, but is outside the next.
		const right = [node(f), node(h)];
		connect(e, b);
		connect(g, h);
		connect(port(8, 'E'), f);
		expect(crossings(middle, right)).toBe(-1);
		expect(crossings(left, middle)).toBe(-1); // b is now shared.
		b.e.c.pop();
		e.g.c.pop();
		expect(crossings(left, middle)).toBe(1);

		const x = port(11, 'E'),
			y = port(12, 'E');
		const u = port(13, 'W'),
			v = port(14, 'W');
		connect(x, y);
		connect(u, v);
		expect(crossings([node(x, y)], [node(u, v)])).toBe(-1);
	});

	it('clears the spline edge map before routing a new graph in the same worker', () => {
		const source = prepareElkWorker(original);
		const worker = engine(
			source.replace(
				'hjb(a.k);hjb(a.b);',
				'hjb(a.k);self.resets.push(a.b.gc());hjb(a.b);self.resets.push(a.b.gc());',
			),
		);
		const input = graph('SPLINES', 'RIGHT');
		// GWT assigns new object IDs ($H) on each solve. Compare each result
		// with the same invocation of a separate, unmodified worker.
		const upstream = engine(original);
		for (const width of [72, 92, 72]) {
			input.children[0].width = width;
			expect(worker.layout(input)).toEqual(upstream.layout(input));
		}
		const { resets } = worker;
		expect(resets.length).toBeGreaterThanOrEqual(6);
		expect(resets[0]).toBe(0);
		expect(resets[2]).toBeGreaterThan(0);
		for (let i = 1; i < resets.length; i += 2) expect(resets[i]).toBe(0);
	});
});
