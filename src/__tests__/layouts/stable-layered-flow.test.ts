import { describe, expect, it, vi } from 'vitest';
import type { FlowEdgeStyle, GraphProjection } from '@/core/types';
import { GraphologyAdapter } from '@/graph/model/graphology-adapter';
import { DEFAULT_GRAPH_FORCE_SETTINGS } from '@/layouts/force-layout';
import { ElkFlowLayout } from '@/layouts/elk-flow-layout';
import {
	applyStableLayout,
	createLayoutSnapshot,
	type StableLayoutOptions,
} from '@/layouts/stable-layout';
import { createStableFlowGrid } from '@/layouts/stable-flow-grid';
import { orderStableFlow } from '@/layouts/stable-flow-order';
import { getFlowShortcutEdges } from '@/layouts/flow-shortcuts';

const adapter = new GraphologyAdapter({
	node: '#222',
	selected: '#333',
	edge: '#111',
	mutedNode: '#444',
	mutedEdge: '#555',
	label: '#666',
	labelBackground: '#fff',
});
const options: StableLayoutOptions = {
	mode: 'flow',
	flowLayout: 'stable-layered',
	forceLayout: false,
	graphSpacing: 1,
	graphForceSettings: DEFAULT_GRAPH_FORCE_SETTINGS,
	flowDirection: 'LR',
	flowEdgeStyle: 'orthogonal',
	flowLayerSpacing: 1,
	flowLaneSpacing: 1,
	arcDirection: 'right',
	arcSpacing: 1,
	arcLabelAngle: 'auto',
	nodeSort: 'name',
	nodeSortDirection: 'asc',
};
type Connection = [string, string, string?];
const chain: Connection[] = [
	['a', 'b'],
	['b', 'c'],
	['a', 'c'],
	['a', 'e'],
	['e', 'f'],
	['c', 'f'],
	['d', 'f'],
];
function projection(ids: string[], links: Connection[]): GraphProjection {
	return {
		rootIds: new Set(),
		nodes: ids.map((id) => ({
			id,
			path: id,
			title: id,
			folder: '',
			tags: [],
			domains: [],
		})),
		edges: links.map(([source, target, relation = 'leads-to']) => ({
			id: [source, relation, target].join('-'),
			relation,
			source,
			target,
			sourcePath: source,
			sourceField: relation,
			directed: true,
		})),
	};
}
async function place(
	ids: string[],
	links: Connection[],
	settings: Partial<StableLayoutOptions> = {},
	snapshot = createLayoutSnapshot(),
) {
	const graph = adapter.fromProjection(
		projection(ids, links),
		snapshot.positions,
	);
	await applyStableLayout(
		graph,
		snapshot,
		ids.filter((id) => !snapshot.positions.has(id)),
		{ ...options, ...settings },
	);
	return {
		positions: Object.fromEntries(snapshot.positions),
		routes: Object.fromEntries(snapshot.edgeRoutes ?? []),
		groups: snapshot.groupGeometries,
		conflicts: snapshot.flowRelationConflictCount,
	};
}
const ids = Array.from('abcdef');
describe('Stable layered flow', () => {
	it('aligns shared neighbors across folders independently of path order', async () => {
		const names = [
			'mass',
			'orbit',
			'force',
			'moon',
			'speed',
			'star',
			'energy',
			'planet',
		];
		const build = async (reverse: boolean) => {
			const paths = names.map(
				(name, i) =>
					(reverse ? 'Unit-' + (7 - i) : 'Unit-' + i) +
					'/' +
					name +
					'.md',
			);
			const links = paths
				.slice(2)
				.map<Connection>((id, i) => [paths[i % 2]!, id, 'related']);
			const { positions } = await place(
				reverse ? [...paths].reverse() : paths,
				reverse ? links.reverse() : links,
			);
			return paths.map((id) => positions[id]!.y);
		};
		const lanes = await build(false);
		expect(await build(true)).toEqual(lanes);
		const branch = lanes.filter((_, i) => i % 2 === 0);
		expect(Math.max(...branch) - Math.min(...branch)).toBe(3 * 104);
		expect(new Set(lanes).size).toBe(names.length);
	});

	it('keeps disconnected additions from stretching established branches', async () => {
		const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
		const links = names
			.slice(1)
			.map<Connection>((id, i) => [names[i]!, id, 'related']);
		const base = await place(names, links);
		const next = await place([...names, 'extra'], links);
		for (const name of names)
			expect(next.positions[name]).toEqual(base.positions[name]);
	});
	it('shortens loose branches and aligns unconstrained neighbors without reversing hard edges', async () => {
		const notes = Array.from('abcdefghij');
		const links: Connection[] = [
			['a', 'b'],
			['b', 'c'],
			['c', 'd'],
			['d', 'e'],
			['f', 'g'],
			['g', 'e'],
			['h', 'e'],
			['i', 'c', 'related'],
			['j', 'h', 'parallel'],
		];
		const settings = {
			flowRelationRules: [
				{
					id: 'same',
					field: 'parallel',
					placement: 'parallel' as const,
				},
			],
		};
		const result = await place(notes, links, settings);
		const p = result.positions;
		expect(p.f!.x).toBe(p.c!.x);
		expect(p.g!.x).toBe(p.d!.x);
		expect(p.h!.x).toBe(p.j!.x);
		expect(p.i!.x).toBe(p.c!.x);
		for (const [a, b, field] of links)
			if (!field) expect(p[a]!.x).toBeLessThan(p[b]!.x);
		expect(
			(await place([...notes].reverse(), [...links].reverse(), settings))
				.positions,
		).toEqual(p);
		const extra = await place([...notes, 'x', 'y', 'z'], links, settings);
		for (const id of notes) expect(extra.positions[id]).toEqual(p[id]);
		expect(
			new Set(
				Object.values(extra.positions).map((v) => JSON.stringify(v)),
			).size,
		).toBe(notes.length + 3);
	});
	it('leaves a gap between dense branches while preserving rank and footprint clearance', async () => {
		const notes = Array.from('abcdefghijkl');
		const links: Connection[] = [];
		// Two wide diamonds with one bridge. IDs interleave the two branches.
		for (const [source, left, right, tip] of [
			['a', 'c', 'e', 'g'],
			['b', 'd', 'f', 'h'],
		] as const) {
			links.push(
				[source, left],
				[source, right],
				[left, tip],
				[right, tip],
				[left, right, 'related'],
			);
		}
		links.push(['g', 'h', 'related']);
		const build = (reverse: boolean) => {
			const graph = adapter.fromProjection(
				projection(
					reverse ? [...notes].reverse() : notes,
					reverse ? [...links].reverse() : links,
				),
			);
			return createStableFlowGrid(graph, {
				...options,
				flowNodeFootprints: new Map([
					['c', { width: 210, height: 244 }],
				]),
			});
		};
		const graph = adapter.fromProjection(projection(notes, links));
		await applyStableLayout(graph, createLayoutSnapshot(), notes, options);
		const weights = graph.getAttribute('flowBranchWeights')!;
		expect([...weights.keys()]).toEqual(['g-related-h']);
		expect(weights.get('g-related-h')).toBeGreaterThan(0.5);
		const { cells, step } = build(false);
		expect(build(true).cells).toEqual(cells);
		expect(cells.get('a')!.branch).toBeDefined();
		expect(cells.get('a')!.branch).toBe(cells.get('g')!.branch);
		expect(cells.get('a')!.branch).not.toBe(cells.get('h')!.branch);
		for (const [a, b, f] of links)
			if (!f)
				expect(cells.get(a)!.layer).toBeLessThan(cells.get(b)!.layer);
		for (const a of cells.values())
			for (const b of cells.values()) {
				if (a.layer !== b.layer || a === b) continue;
				const distance = Math.abs(a.cross - b.cross) / step;
				expect(distance).toBeGreaterThanOrEqual(
					(a.span + b.span) / 2 + (a.branch !== b.branch ? 1.5 : 0),
				);
			}
	});
	it.each<FlowEdgeStyle>([
		'orthogonal',
		'curve',
		'spline',
		'straight',
		'bundled',
	])(
		'gives the same %s output after insertion, permutation and manual refresh',
		async (flowEdgeStyle) => {
			const old = createLayoutSnapshot();
			const spy = vi.spyOn(ElkFlowLayout.prototype, 'apply');
			try {
				const expected = await place(ids, chain, { flowEdgeStyle });
				const nonEmpty =
					flowEdgeStyle === 'straight' ? 0 : chain.length;
				expect(Object.keys(expected.routes)).toHaveLength(nonEmpty);
				for (const r of Object.values(expected.routes)) {
					expect(r.start).toEqual(expected.positions[r.source]);
					expect(r.commands.at(-1)!.to).toEqual(
						expected.positions[r.target],
					);
					for (const { to } of r.commands)
						expect(
							Number.isFinite(to.x) && Number.isFinite(to.y),
						).toBe(true);
				}
				await place(
					['a', 'b', 'z'],
					[['a', 'b']],
					{ flowEdgeStyle },
					old,
				);
				old.positions.set('a', { x: 512, y: 719 });
				expect(
					await place(
						[...ids].reverse(),
						[...chain].reverse(),
						{ flowEdgeStyle },
						old,
					),
				).toEqual(expected);
				expect(
					await place(
						ids,
						chain,
						{ flowEdgeStyle, forceLayout: true },
						old,
					),
				).toEqual(expected);
				expect(spy).not.toHaveBeenCalled();
			} finally {
				spy.mockRestore();
			}
		},
	);
	it('does not spread collision offsets to later columns, even when the new note sorts first', async () => {
		const full = await place(ids, chain);
		for (const added of ['A', 'ab', 'X', 'z']) {
			for (const parents of [[], ['a'], ['a', 'b'], ['b', 'c', 'd']]) {
				const result = await place(
					[...ids, added],
					[
						...chain,
						...parents.map<Connection>((parent) => [parent, added]),
					],
				);
				for (const id of ids) {
					const a = full.positions[id]!,
						b = result.positions[id]!;
					expect(a.x).toBe(b.x);
					if (a.x !== result.positions[added]!.x)
						expect(b.y).toBe(a.y);
					expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(104);
				}
			}
		}
	});
	it.each(['LR', 'RL', 'TD', 'DT'] as const)(
		'places prerequisites before dependents on screen in %s and keeps logical endpoints',
		async (flowDirection) => {
			const links: Connection[] = [
				['b', 'a', 'prerequisite'],
				['b', 'c', 'next'],
				['b', 'd', 'related'],
				['b', 'e', 'up'],
			];
			const updated = await place(ids, links, { flowDirection });
			const { a, b, c, d, e } = updated.positions;
			const measure = ({ x, y }: { x: number; y: number }) =>
				flowDirection === 'LR'
					? x
					: flowDirection === 'RL'
						? -x
						: flowDirection === 'TD'
							? -y
							: y;
			expect(measure(a!)).toBeLessThan(measure(b!));
			for (const n of [c, d, e]) expect(measure(n!)).toBe(measure(a!));
			expect(updated.routes['b-prerequisite-a']).toMatchObject({
				source: 'b',
				target: 'a',
				start: b,
			});
			expect(Object.keys(updated.routes)).toHaveLength(4);
		},
	);
	it('obeys explicit before/after/parallel overrides and keeps every edge of a cycle', async () => {
		const links: Connection[] = [
			['a', 'b', 'up'],
			['b', 'c', 'next'],
			['c', 'd', 'related'],
			['d', 'e'],
			['e', 'c'],
		];
		const flowRelationRules: NonNullable<
			StableLayoutOptions['flowRelationRules']
		> = [
			{ id: 'u', field: 'UP', placement: 'before' },
			{ id: 'n', field: 'next', placement: 'after' },
			{ id: 'r', field: 'related', placement: 'parallel' },
		];
		const x = await place(ids, links, { flowRelationRules });
		expect(x.positions.b!.x).toBeLessThan(x.positions.a!.x);
		expect(x.positions.b!.x).toBeLessThan(x.positions.c!.x);
		expect(x.positions.c!.x).toBe(x.positions.d!.x);
		expect(x.positions.c!.x).toBe(x.positions.e!.x);
		expect(x.conflicts).toBe(2);
		expect(Object.keys(x.routes)).toHaveLength(links.length);
		expect(
			await place(ids, [...links].reverse(), { flowRelationRules }),
		).toEqual(x);
	});
	it('reconstructs a column for an edge-only edit, then recovers the original layout on undo', async () => {
		const snapshot = createLayoutSnapshot();
		const original = await place(ids, [], {}, snapshot);
		const edited = await place(ids, chain, {}, snapshot);
		expect(edited.positions.f!.x).toBeGreaterThan(original.positions.f!.x);
		expect(await place(ids, [], {}, snapshot)).toEqual(original);
		expect(await place([], [], {}, snapshot)).toEqual({
			positions: {},
			routes: {},
			groups: [],
			conflicts: 0,
		});
	});
	it.each(['LR', 'TD'] as const)(
		'reserves measured text boxes and separate group frames in %s',
		async (flowDirection) => {
			const footprints = new Map(
				ids.map((id) => [
					id,
					{
						width: id === 'a' ? 642 : 198,
						height: id === 'b' ? 288 : 60,
					},
				]),
			);
			const groups = [
				{
					id: 'one',
					name: 'One',
					color: '#fff',
					mode: 'manual' as const,
					padding: 1,
				},
				{
					id: 'two',
					name: 'Two',
					color: '#888',
					mode: 'manual' as const,
					padding: 1,
					shape: 'circle' as const,
				},
			];
			const groupByNode = new Map(
				ids.map((id) => [id, 'acf'.includes(id) ? 'one' : 'two']),
			);
			const result = await place(ids, chain, {
				flowDirection,
				flowNodeFootprints: footprints,
				groups,
				groupByNode,
			});
			expect(result.groups).toHaveLength(2);
			const frames = result.groups.map((g) => {
				if (g.kind !== 'flow-container')
					throw Error('Expected flow frame');
				for (const id of g.nodeIds) {
					const center = result.positions[id]!,
						box = footprints.get(id)!;
					expect(center.x - box.width / 2).toBeGreaterThanOrEqual(
						g.x,
					);
					expect(center.y - box.height / 2).toBeGreaterThanOrEqual(
						g.y,
					);
					expect(center.x + box.width / 2).toBeLessThanOrEqual(
						g.x + g.width,
					);
					expect(center.y + box.height / 2).toBeLessThanOrEqual(
						g.y + g.height,
					);
				}
				return g;
			});
			const a = frames[0]!,
				b = frames[1]!;
			expect(a.x + a.width <= b.x || b.y + b.height <= a.y).toBe(true);
			expect(b.width).toBe(b.height);
		},
	);
	it('bounds empty lanes and movement across sparse folder insertions', () => {
		const notes = [
			'Physics',
			'English',
			'Math',
			'Algebra',
			'Food',
			'Biology',
			'Literature',
			'Films',
		].map((folder) => folder + '/note.md');
		const layouts = new Map<number, Map<string, number>>();
		let moves = 0;
		let totalSpan = 0;
		for (let mask = 1; mask < 1 << notes.length; mask++) {
			const names = notes.filter((_, i) => mask & (1 << i));
			const graph = adapter.fromProjection(projection(names, []));
			const { cells, step } = createStableFlowGrid(graph, options);
			const rows = new Map(
				Array.from(cells, ([id, cell]) => [id, cell.cross / step]),
			);
			layouts.set(mask, rows);
			const span =
				Math.max(...rows.values()) - Math.min(...rows.values()) + 1;
			expect(new Set(rows.values()).size).toBe(names.length);
			totalSpan += span;
			for (let i = 0; i < notes.length; i++) {
				if (!(mask & (1 << i))) continue;
				const previous = layouts.get(mask ^ (1 << i));
				if (!previous) continue;
				for (const [id, before] of previous) {
					const delta = Math.abs(rows.get(id)! - before);
					expect(delta).toBeLessThanOrEqual(1);
					moves += delta;
				}
			}
		}
		// The former bounds used 2209 lanes and moved 2816 of 3584 old notes.
		expect(moves).toBeLessThanOrEqual(2128);
		expect(totalSpan).toBeLessThanOrEqual(1270);
	});

	it.each(['LR', 'RL', 'TD', 'DT'] as const)(
		'reserves the lane gap between mixed size notes in %s',
		(flowDirection) => {
			const names = ['Physics/a', 'Food/b', 'Math/c', 'English/d'];
			const footprints = new Map(
				names.map((id, i) => [
					id,
					{ width: 120 + i * 240, height: 44 + i * 75 },
				]),
			);
			const grid = createStableFlowGrid(
				adapter.fromProjection(projection(names, [])),
				{ ...options, flowDirection, flowNodeFootprints: footprints },
			);
			const horizontal = flowDirection === 'LR' || flowDirection === 'RL';
			let end = -Infinity;
			for (const cell of grid.cells.values()) {
				const half = (horizontal ? cell.height : cell.width) / 2;
				expect(cell.cross - half).toBeGreaterThanOrEqual(
					end + grid.laneGap,
				);
				end = cell.cross + half;
			}
		},
	);

	it('keeps narrow branches stable when a new branch sorts earlier', async () => {
		const names = ids.map(
			(name, i) => `Course/Unit-${i % 3}/Lesson/${name}.md`,
		);
		const links = chain.map<Connection>(([x, y]) => [
			names[ids.indexOf(x)]!,
			names[ids.indexOf(y)]!,
		]);
		const old = await place(names, links);
		const leaf = 'A/Another/Folder/new.md';
		for (const appended of [
			[],
			[
				[names[0]!, leaf],
				[names[3]!, leaf],
			] as Connection[],
		]) {
			const complete = await place(
				[...names, leaf],
				[...links, ...appended],
			);
			const reversed = await place(
				[leaf, ...names].reverse(),
				[...links, ...appended].reverse(),
			);
			expect(complete).toEqual(reversed);
			for (const id of names) {
				const a = old.positions[id]!;
				const b = complete.positions[id]!;
				expect(b.x).toBe(a.x);
				expect(Math.abs(b.y - a.y)).toBeLessThanOrEqual(
					b.x === complete.positions[leaf]!.x ? 104 : 0,
				);
			}
		}
	});
	it('separates unrelated horizontal segments even when two adjacent links swap rows', async () => {
		const links = ids
			.slice(0, 3)
			.flatMap((a) => ids.slice(3).map<Connection>((b) => [a, b]));
		const graph = adapter.fromProjection(projection(ids, links));
		const snapshot = createLayoutSnapshot();
		await applyStableLayout(graph, snapshot, ids, options);
		expect(graph.getAttribute('flowMinSpacing')).toBe(104);
		const segments: {
			left: number;
			right: number;
			row: number;
			from: string;
			to: string;
		}[] = [];
		for (const route of snapshot.edgeRoutes!.values()) {
			let previous = route.start;
			for (const { to } of route.commands) {
				expect(previous.x === to.x || previous.y === to.y).toBe(true);
				if (previous.y === to.y) {
					const left = Math.min(previous.x, to.x),
						right = Math.max(previous.x, to.x);
					for (const other of segments) {
						if (
							other.row !== to.y ||
							route.source === other.from ||
							route.target === other.to
						)
							continue;
						expect(
							Math.min(right, other.right),
						).toBeLessThanOrEqual(Math.max(left, other.left));
					}
					segments.push({
						left,
						right,
						row: to.y,
						from: route.source,
						to: route.target,
					});
				}
				previous = to;
			}
		}
	});

	it('orders a deep chain and collapses a large cycle without recursion', () => {
		const names = Array.from({ length: 12000 }, (_, i) => String(i));
		const edges = names
			.slice(1)
			.map<Connection>((id, i) => [names[i]!, id]);
		const graph = adapter.fromProjection(projection(names, edges));
		const order = orderStableFlow(graph, [], () => 0);
		expect(order.nodes.at(-1)?.layer).toBe(11999);
		const loop = adapter.fromProjection(
			projection(names, [...edges, ['11999', '0']]),
		);
		expect(
			orderStableFlow(loop, [], () => 0).nodes.every(
				(n) => n.layer === 0,
			),
		).toBe(true);
	});
	it('simplifies only the display of the complete canonical graph', async () => {
		const graph = adapter.fromProjection(projection(ids, chain));
		const snapshot = createLayoutSnapshot();
		await applyStableLayout(graph, snapshot, ids, options);
		const geometry = JSON.stringify([...snapshot.edgeRoutes!]);
		expect([...getFlowShortcutEdges(graph)]).toEqual(['a-leads-to-c']);
		expect(graph.size).toBe(chain.length);
		expect(JSON.stringify([...snapshot.edgeRoutes!])).toBe(geometry);
	});
});
