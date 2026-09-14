import Graph from 'graphology';
import { describe, expect, it } from 'vitest';
import { immediateNeighborhood } from '@/graph/model/neighborhood';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';

function fixture() {
	const graph = new Graph({ multi: true });
	for (const id of ['a', 'b', 'c']) graph.addNode(id, { hidden: false });
	graph.addDirectedEdgeWithKey('ab', 'a', 'b', { hidden: true });
	graph.addUndirectedEdgeWithKey('ac', 'a', 'c', { hidden: false });
	return graph as RuntimeGraph;
}

describe('visible focus neighborhood', () => {
	it('keeps the focus node and only neighbors connected by visible edges', () => {
		const graph = fixture();
		expect(immediateNeighborhood(graph, 'a')).toEqual(new Set(['a', 'c']));
		expect(immediateNeighborhood(graph, 'b')).toEqual(new Set(['b']));
		graph.setEdgeAttribute('ab', 'hidden', false);
		expect(immediateNeighborhood(graph, 'a')).toEqual(
			new Set(['a', 'b', 'c']),
		);
		graph.setEdgeAttribute('ab', 'styleHidden', true);
		expect(immediateNeighborhood(graph, 'a')).toEqual(new Set(['a', 'c']));
	});
	it('retains neighbors with another visible parallel or reverse relationship', () => {
		const graph = fixture();
		graph.addDirectedEdgeWithKey('ba', 'b', 'a', {
			...graph.getEdgeAttributes('ab'),
			hidden: false,
		});
		expect(immediateNeighborhood(graph, 'a')).toEqual(
			new Set(['a', 'b', 'c']),
		);
		graph.setEdgeAttribute('ba', 'hidden', true);
		expect(immediateNeighborhood(graph, 'a')).toEqual(new Set(['a', 'c']));
	});
	it('excludes hidden neighbor nodes', () => {
		const graph = fixture();
		graph.setNodeAttribute('c', 'hidden', true);
		expect(immediateNeighborhood(graph, 'a')).toEqual(new Set(['a']));
	});
	it('uses logical endpoints across hidden bend nodes without exposing bends', () => {
		const graph = fixture();
		graph.addNode('bend', {
			...graph.getNodeAttributes('a'),
			hidden: true,
			isBend: true,
		});
		graph.addDirectedEdgeWithKey('first', 'a', 'bend', {
			...graph.getEdgeAttributes('ab'),
			hidden: false,
			logicalSource: 'a',
			logicalTarget: 'b',
		});
		graph.addDirectedEdgeWithKey('last', 'bend', 'b', {
			...graph.getEdgeAttributes('ab'),
			hidden: false,
			logicalSource: 'a',
			logicalTarget: 'b',
		});
		expect(immediateNeighborhood(graph, 'a')).toEqual(
			new Set(['a', 'b', 'c']),
		);
		expect(immediateNeighborhood(graph, 'b')).toEqual(new Set(['b', 'a']));
		graph.setEdgeAttribute('first', 'hidden', true);
		graph.setEdgeAttribute('last', 'hidden', true);
		expect(immediateNeighborhood(graph, 'b')).toEqual(new Set(['b']));
	});
});
