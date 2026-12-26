import { describe, expect, it, vi } from 'vitest';
import { WorkspaceRenderCoordinator } from '@/ui/workspace/renderer-coordinator';
import type { WorkspaceRendererLifecycle } from '@/ui/workspace/renderer-lifecycle';
import * as palettes from '@/graph/styles/graph-styles';
import { setNodeStyleOverridesInState } from '@/workspace/state/style-state';
import { withChartStyle } from '@/__tests__/fixtures/chart-style';
import type { GraphProjection, WorkspaceState } from '@/core/types';
import type { GraphPalette } from '@/graph/styles/graph-styles';
import {
	createWorkspaceRuntimeGraph,
	syncWorkspaceRuntimeGraphStyles,
} from '@/ui/workspace/runtime-graph';
import { createWorkspaceState } from '@/workspace/state/workspace-state';

const palette: GraphPalette = {
	node: '#111111',
	selected: '#222222',
	edge: '#333333',
	mutedNode: '#555555',
	mutedEdge: '#666666',
	label: '#777777',
	labelBackground: 'rgba(0, 0, 0, 0.8)',
};

const projection: GraphProjection = {
	nodes: ['A', 'B', 'C'].map((title) => ({
		id: title + '.md',
		path: title + '.md',
		title,
		folder: '',
		domains: [],
		tags: [],
	})),
	edges: ['A.md', 'C.md'].map((source) => ({
		id: source + '->B.md',
		source,
		target: 'B.md',
		relation: 'leads-to',
		directed: true,
		sourcePath: source,
		sourceField: 'leads-to',
	})),
	rootIds: new Set(['A.md']),
};

const positions = new Map(
	projection.nodes.map(({ id }, x) => [id, { x, y: 0 }]),
);

function setup() {
	const state = createWorkspaceState(200);
	const graph = createWorkspaceRuntimeGraph(
		projection,
		positions,
		state,
		palette,
	);
	const recolored = withChartStyle(state, {
		nodeOverrides: { color: '#bb4400' },
	});
	return { graph, recolored };
}

describe('graph node style synchronization', () => {
	it.each(['sigma', 'g6'] as const)(
		'routes paint-only changes to Sigma with a saved %s preference',
		(preference) => {
			const state = {
				...createWorkspaceState(200),
				renderer: preference,
				projection,
			};
			const runtimeGraph = createWorkspaceRuntimeGraph(
				projection,
				positions,
				state,
				palette,
			);
			const refreshGraphStyles = vi.fn();
			const rebuild = vi.fn(async () => {});
			const lifecycle = {
				renderer: {
					capabilities: { kind: 'sigma' },
					runtimeGraph,
					refreshGraphStyles,
				},
				rebuild,
				setSelection: vi.fn(),
				setHovered: vi.fn(),
			} as unknown as WorkspaceRendererLifecycle;
			const coordinator = new WorkspaceRenderCoordinator({
				window: {
					requestAnimationFrame: vi.fn(() => 1),
					cancelAnimationFrame: vi.fn(),
				},
				rendererLifecycle: lifecycle,
				readCanvas: () => ({}) as HTMLDivElement,
				readHoveredNodeId: () => undefined,
				syncRendererGroups: vi.fn(),
				setRendererError: vi.fn(),
			});
			const read = vi
				.spyOn(palettes, 'readGraphPalette')
				.mockReturnValue(palette);
			try {
				coordinator.apply(state, state);
				rebuild.mockClear();
				const paint = setNodeStyleOverridesInState(state, {
					color: '#004400',
					opacity: 0.4,
				});
				coordinator.apply(paint, state);
				expect(refreshGraphStyles).toHaveBeenCalledWith([
					'A.md',
					'B.md',
					'C.md',
				]);
				refreshGraphStyles.mockClear();
				const same = setNodeStyleOverridesInState(paint, {
					color: '#004400',
					opacity: 0.4,
				});
				coordinator.apply(same, paint);
				expect(refreshGraphStyles).not.toHaveBeenCalled();
				const resize = setNodeStyleOverridesInState(same, { size: 20 });
				coordinator.apply(resize, same);
				expect(refreshGraphStyles).toHaveBeenCalledWith(undefined);
				expect(rebuild).not.toHaveBeenCalled();
			} finally {
				read.mockRestore();
				coordinator.dispose();
			}
		},
	);
	it('updates node colors without visiting or writing edges', () => {
		const { graph, recolored } = setup();
		const visit = vi.spyOn(graph, 'forEachEdge');
		const writeEdge = vi.spyOn(graph, 'mergeEdgeAttributes');

		syncWorkspaceRuntimeGraphStyles(graph, projection, recolored, palette);
		expect(graph.getNodeAttribute('A.md', 'color')).toBe('#bb4400');
		expect(visit).not.toHaveBeenCalled();
		expect(writeEdge).not.toHaveBeenCalled();
	});

	it('skips node writes when the same style is reapplied', () => {
		const { graph, recolored } = setup();
		syncWorkspaceRuntimeGraphStyles(graph, projection, recolored, palette);
		const writeNode = vi.spyOn(graph, 'mergeNodeAttributes');
		syncWorkspaceRuntimeGraphStyles(graph, projection, recolored, palette);
		expect(writeNode).not.toHaveBeenCalled();
	});

	it('matches full rebuilds through edge edits, timeline visibility and trace exit', () => {
		const { graph, recolored } = setup();
		function check(data: GraphProjection, state: WorkspaceState) {
			syncWorkspaceRuntimeGraphStyles(graph, data, state, palette);
			const fresh = createWorkspaceRuntimeGraph(
				data,
				positions,
				state,
				palette,
			);
			expect(graph.getAttribute('traceActive')).toBe(
				fresh.getAttribute('traceActive'),
			);
			for (const { id } of data.nodes) {
				expect(graph.getNodeAttributes(id)).toEqual(
					fresh.getNodeAttributes(id),
				);
			}
			for (const { id } of data.edges) {
				expect(graph.getEdgeAttributes(id)).toEqual(
					fresh.getEdgeAttributes(id),
				);
			}
		}

		check(projection, recolored);
		const edited = withChartStyle(recolored, {
			linkOverrides: { color: '#008844' },
		});
		check(projection, edited);
		expect(graph.getEdgeAttribute('A.md->B.md', 'color')).toBe('#008844');
		check({ ...projection, hiddenNodeIds: new Set(['B.md']) }, edited);
		expect(graph.getEdgeAttribute('A.md->B.md', 'hidden')).toBe(true);
		check(projection, edited);
		expect(graph.getEdgeAttribute('A.md->B.md', 'hidden')).toBe(false);

		edited.trace = { mode: 'downstream', source: 'A.md' };
		check(projection, edited);
		expect(graph.getAttribute('traceActive')).toBe(true);
		edited.trace = undefined;
		check(projection, edited);
	});
});
