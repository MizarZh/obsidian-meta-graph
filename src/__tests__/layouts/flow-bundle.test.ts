import Graph from 'graphology';
import { describe, expect, it } from 'vitest';
import type { FlowDirection } from '@/core/types';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import { createBundledFlowRoutes } from '@/layouts/elk-flow-layout';

function example(
	direction: FlowDirection = 'LR',
	incoming = false,
	reverse = false,
) {
	const graph: RuntimeGraph = new Graph({ multi: true });
	const horizontal = direction === 'LR' || direction === 'RL';
	const sign = direction === 'RL' || direction === 'TD' ? -1 : 1;
	const point = (p: number, c: number) =>
		horizontal ? { x: p * sign, y: c } : { x: c, y: p * sign };
	const nodes: [string, number, number][] = [
		['hub', 0, 0],
		['a', 320, -144],
		['b', 640, 144],
	];
	for (const [id, p, c] of reverse ? nodes.reverse() : nodes) {
		graph.addNode(id, {
			...point(p, c),
			label: id,
			path: id,
			folder: '',
			size: 6,
			color: '#000',
			domains: [],
			tags: [],
		});
	}
	for (const id of reverse ? ['b', 'a'] : ['a', 'b']) {
		graph.addDirectedEdgeWithKey(
			id,
			incoming ? id : 'hub',
			incoming ? 'hub' : id,
			{
				relation: 'leads-to',
				sourceField: 'leads_to',
				type: 'arrow',
				size: 1,
				color: '#000',
				hidden: false,
				label: '',
				forceLabel: false,
				lineStyle: 'solid',
			},
		);
	}
	return { graph, point };
}

describe('flow bundles', () => {
	for (const direction of ['LR', 'RL', 'TD', 'DT'] as const) {
		for (const incoming of [true, false]) {
			it(`shares a long ${incoming ? 'incoming' : 'outgoing'} trunk across layers in ${direction}`, () => {
				const { graph, point } = example(direction, incoming);
				const snapshot = graph.export();
				const routes = createBundledFlowRoutes(
					graph,
					new Map(),
					direction,
				);
				expect(graph.export()).toEqual(snapshot);
				expect(routes).toEqual(
					createBundledFlowRoutes(
						example(direction, incoming, true).graph,
						new Map(),
						direction,
					),
				);
				const path = (id: string) =>
					incoming
						? routes.get(id)!.slice().reverse()
						: routes.get(id)!;
				const a = path('a'),
					b = path('b');
				expect(a.slice(0, 2)).toEqual(b.slice(0, 2));
				expect(a[2]).toEqual(
					point(
						direction === 'LR' || direction === 'RL' ? 252 : 290,
						0,
					),
				);
				expect(b[2]).toEqual(
					point(
						direction === 'LR' || direction === 'RL' ? 572 : 610,
						0,
					),
				);
			});
		}
	}

	it('uses one turn for leaves of different widths in the same layer', () => {
		const { graph } = example();
		graph.setNodeAttribute('b', 'x', 320);
		const routes = createBundledFlowRoutes(
			graph,
			new Map(),
			'LR',
			new Map([['b', { width: 200, height: 44 }]]),
		);
		expect(routes.get('a')![2]).toEqual({ x: 212, y: 0 });
		expect(routes.get('b')![2]).toEqual(routes.get('a')![2]);
	});

	it('keeps a separate branch at the same source clear of the new trunk', () => {
		const { graph, point } = example();
		graph.addNode('sibling', {
			...graph.getNodeAttributes('a'),
			...point(920, -85),
		});
		graph.addDirectedEdgeWithKey('other', 'hub', 'sibling', {
			...graph.getEdgeAttributes('a'),
			sourceField: 'other',
		});
		const base = new Map([
			['a', [point(140, 0), point(140, -144)]],
			['b', [point(260, 0), point(260, 144)]],
			['other', [point(170, 0), point(170, -85)]],
		]);
		const routes = createBundledFlowRoutes(graph, base);
		expect(routes.get('other')).toEqual(base.get('other'));
		const path = [point(0, 0), ...routes.get('a')!, point(320, -144)];
		for (let i = 1; i < path.length; i++) {
			const from = path[i - 1]!,
				to = path[i]!;
			if (
				from.x === to.x &&
				Math.min(from.y, to.y) < -85 &&
				Math.max(from.y, to.y) > -85
			)
				expect(from.x).toBeLessThanOrEqual(170);
		}
	});

	it('keeps measured obstacles clear and retains a safe base route when the fan cannot fit', () => {
		const { graph, point } = example();
		graph.addNode('wall', {
			...graph.getNodeAttributes('hub'),
			...point(180, 0),
		});
		const base = new Map([
			[
				'a',
				[
					point(70, 0),
					point(70, -220),
					point(280, -220),
					point(280, -144),
				],
			],
			[
				'b',
				[
					point(70, 0),
					point(70, 220),
					point(570, 220),
					point(570, 144),
				],
			],
		]);
		const routes = createBundledFlowRoutes(
			graph,
			base,
			'LR',
			new Map([['wall', { width: 180, height: 360 }]]),
		);
		expect(routes).toEqual(base);
		expect(routes.get('a')).not.toBe(base.get('a'));
	});

	it('keeps two different connection fields independent', () => {
		const { graph, point } = example();
		graph.setEdgeAttribute('a', 'sourceField', 'other');
		const base = new Map([
			['a', [point(140, 0), point(140, -144)]],
			['b', [point(260, 0), point(260, 144)]],
		]);
		expect(createBundledFlowRoutes(graph, base)).toEqual(base);
	});

	it('avoids a blocked branch even when the trunk itself is free', () => {
		const { graph, point } = example();
		graph.addNode('label', {
			...graph.getNodeAttributes('hub'),
			...point(252, -72),
			flowTextBox: {
				text: 'label',
				width: 146,
				height: 48,
				fontSize: 12,
				bold: false,
				italic: false,
			},
		});
		const base = new Map([
			['a', [point(138, 0), point(138, -144)]],
			['b', [point(260, 0), point(260, 144)]],
		]);
		const routes = createBundledFlowRoutes(graph, base);
		expect(
			routes.get('a')!.some((p) => p.x > 173 && p.x < 331 && p.y === 0),
		).toBe(false);
	});

	it.each([252, 252 + 1e-12])(
		'keeps a branch clear of an unrelated segment at %s',
		(track) => {
			const { graph, point } = example();
			for (const [id, p, c] of [
				['c', -240, -100],
				['d', 900, -40],
			] as const) {
				graph.addNode(id, {
					...graph.getNodeAttributes('hub'),
					...point(p, c),
				});
			}
			graph.addDirectedEdgeWithKey('other', 'c', 'd', {
				...graph.getEdgeAttributes('a'),
			});
			const base = new Map([
				['a', [point(140, 0), point(140, -144)]],
				['b', [point(260, 0), point(260, 144)]],
				['other', [point(track, -100), point(track, -40)]],
			]);
			const routes = createBundledFlowRoutes(graph, base);
			expect(routes.get('other')).toEqual(base.get('other'));
			expect(routes.get('a')!.some((p) => p.x === 252)).toBe(false);
		},
	);
});
