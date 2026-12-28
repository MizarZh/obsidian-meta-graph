import Graph from 'graphology';
import { describe, expect, it } from 'vitest';
import type {
	RuntimeGraph,
	RuntimeEdgeAttributes,
} from '@/graph/model/graphology-adapter';
import { createBendNode } from '@/__tests__/fixtures/bend-node';
import { getFlowShortcutEdges } from '@/layouts/flow-shortcuts';

const edge: RuntimeEdgeAttributes = {
	relation: 'prerequisite',
	type: 'arrow',
	size: 1,
	color: '#aaa',
	hidden: false,
	label: '',
	forceLabel: false,
	lineStyle: 'solid',
};

function fixture(ids = ['ab', 'bc', 'ac']): RuntimeGraph {
	const graph: RuntimeGraph = new Graph({ multi: true });
	for (const id of ids) {
		const from = id[0]!,
			to = id[1]!;
		for (const node of [from, to]) {
			if (!graph.hasNode(node))
				graph.addNode(node, {
					...createBendNode(0, 0),
					isBend: false,
					path: node,
				});
		}
		graph.addDirectedEdgeWithKey(id, from, to, { ...edge });
	}
	return graph;
}

describe('Flow shortcut edges', () => {
	it('keeps parallel hops, reduces nested shortcuts independently of order and leaves graph intact', () => {
		const ids = ['ab', 'ab2', 'bc', 'cd', 'ac', 'ac2', 'ad', 'bd', 'aa'];
		for (const order of [ids, [...ids].reverse()]) {
			const graph = fixture(order);
			const before = JSON.stringify(graph.export());
			expect([...getFlowShortcutEdges(graph)]).toEqual([
				'ac',
				'ac2',
				'ad',
				'bd',
			]);
			expect(JSON.stringify(graph.export())).toBe(before);
		}
	});

	it('leaves a direct path visible while tracing, then resumes simplification', () => {
		const graph = fixture();
		graph.setAttribute('traceActive', true);
		expect(getFlowShortcutEdges(graph).size).toBe(0);
		graph.setAttribute('traceActive', false);
		expect([...getFlowShortcutEdges(graph)]).toEqual(['ac']);
		graph.setNodeAttribute('b', 'opacity', 0);
		expect(getFlowShortcutEdges(graph).size).toBe(0);
	});

	it('keeps cyclic groups intact without disabling other relations', () => {
		const graph = fixture(['ab', 'bc', 'ac', 'ca', 'xy', 'yz', 'xz']);
		for (const id of ['xy', 'yz', 'xz'])
			graph.setEdgeAttribute(id, 'relation', 'next');
		expect([...getFlowShortcutEdges(graph)]).toEqual(['xz']);
	});

	it.each([
		{ hidden: true },
		{ opacity: 0 },
		{ styleHidden: true },
		{ mergedInto: 'reverse' },
		{ mergedReverse: 'reverse' },
		{ kind: 'plain-link' },
		{ kind: 'unresolved-link' },
		{ semantic: false },
		{ relation: 'next' },
		{ sourceField: 'other' },
	] satisfies Partial<RuntimeEdgeAttributes>[])(
		'ignores %o as both witness and candidate',
		(attrs) => {
			for (const id of ['ab', 'ac']) {
				const graph = fixture();
				graph.mergeEdgeAttributes(id, attrs);
				expect(getFlowShortcutEdges(graph).size).toBe(0);
			}
		},
	);

	it('excludes hidden endpoints, undirected edges and non-hierarchical relations', () => {
		for (const id of ['a', 'b', 'c']) {
			const graph = fixture();
			graph.setNodeAttribute(id, 'hidden', true);
			expect(getFlowShortcutEdges(graph).size).toBe(0);
		}
		const mixed = fixture(['ab', 'ac']);
		mixed.addUndirectedEdgeWithKey('bc', 'b', 'c', edge);
		expect(getFlowShortcutEdges(mixed).size).toBe(0);
		for (const relation of ['related', 'link']) {
			const graph = fixture();
			graph.forEachEdge((id) =>
				graph.setEdgeAttribute(id, 'relation', relation),
			);
			expect(getFlowShortcutEdges(graph).size).toBe(0);
		}
	});

	it('respects bidirectional fields even without a reverse runtime edge', () => {
		const graph = fixture();
		expect(
			getFlowShortcutEdges(graph, [
				{ id: 'p', field: 'Prerequisite', mode: 'bidirectional' },
			]).size,
		).toBe(0);
		expect([
			...getFlowShortcutEdges(graph, [
				{ id: 'p', field: 'Prerequisite', mode: 'directed' },
			]),
		]).toEqual(['ac']);
	});
	it('uses logical endpoints and IDs, rejecting partially hidden routes', () => {
		const graph = fixture();
		for (const id of graph.edges()) {
			const logicalSource = graph.source(id),
				logicalTarget = graph.target(id);
			const attrs = {
				...edge,
				logicalSource,
				logicalTarget,
				logicalEdgeId: id,
			};
			graph.dropEdge(id);
			graph.addNode(id, createBendNode(1, 2));
			graph.addDirectedEdgeWithKey(id + '1', logicalSource, id, {
				...attrs,
				type: 'line',
			});
			graph.addDirectedEdgeWithKey(id + '2', id, logicalTarget, {
				...attrs,
			});
		}
		expect([...getFlowShortcutEdges(graph)]).toEqual(['ac']);
		graph.setEdgeAttribute('ab1', 'hidden', true);
		expect(getFlowShortcutEdges(graph).size).toBe(0);
	});

	it('walks long chains without recursion', () => {
		const graph = fixture([]);
		for (let i = 0; i <= 12000; i++) {
			graph.addNode(String(i), {
				...createBendNode(i, 0),
				isBend: false,
			});
			if (i) graph.addDirectedEdge(String(i - 1), String(i), edge);
		}
		graph.addDirectedEdgeWithKey('long', '0', '12000', edge);
		expect([...getFlowShortcutEdges(graph)]).toEqual(['long']);
	});
});
