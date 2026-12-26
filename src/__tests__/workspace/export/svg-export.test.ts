import Graph from 'graphology';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
	GraphPosition,
	RuntimeGraph,
	RuntimeEdgeAttributes,
} from '@/graph/model/graphology-adapter';
import type { PlanarRenderer } from '@/graph/renderers/renderer-contracts';
import { createWorkspaceState } from '@/workspace/state/workspace-state';
import { createSvgExport } from '@/workspace/export/svg-export';

afterEach(() => vi.unstubAllGlobals());

// Exercise the exporter with deterministic horizontal SVG path tangents.
class ElementStub {
	children: ElementStub[] = [];
	attributes: Record<string, string> = {};
	textContent = '';
	classList = { add: vi.fn() };
	constructor(readonly tag: string) {}
	setAttribute(key: string, value: string) {
		this.attributes[key] = value;
	}
	removeAttribute(key: string) {
		delete this.attributes[key];
	}
	appendChild(child: ElementStub) {
		this.children.push(child);
	}
	remove() {}
	getTotalLength() {
		return 100;
	}
	getPointAtLength(x: number) {
		return { x, y: 20 };
	}
}

const title = '经典力学与电磁学的基本原理';
async function render(
	relation: string,
	merged = true,
	flow = false,
	maxWidth = 0,
	renderer?: 'sigma' | 'g6',
) {
	const elements: ElementStub[] = [];
	vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
	vi.stubGlobal(
		'XMLSerializer',
		class {
			serializeToString() {
				return '<svg/>';
			}
		},
	);
	const canvas = {
		ownerDocument: {
			fonts: { ready: Promise.resolve() },
			defaultView: {
				getComputedStyle: () => ({ fontFamily: 'sans-serif' }),
			},
			createElementNS: (_ns: string, tag: string) => {
				const element = new ElementStub(tag);
				elements.push(element);
				return element;
			},
			createElement: () => ({
				getContext: () => ({
					measureText: (text: string) => ({
						width: text.length * 14,
					}),
				}),
			}),
		},
		parentElement: new ElementStub('div'),
		getBoundingClientRect: () => ({ width: 400, height: 300 }),
		createSpan: () => ({ style: {}, remove: vi.fn() }),
	} as unknown as HTMLElement;
	const graph: RuntimeGraph = new Graph({ multi: true });
	for (const [i, id] of ['A', 'B'].entries()) {
		graph.addNode(id, {
			label: i ? 'B' : title,
			flowLabel: flow,
			x: i * 100,
			y: 20,
			size: 5,
			color: '#123456',
			path: id,
			folder: '',
			tags: [],
			domains: [],
		});
	}
	const edge: RuntimeEdgeAttributes = {
		relation,
		type: 'arrow',
		size: 1,
		color: '#123456',
		hidden: false,
		label: '',
		forceLabel: false,
		lineStyle: 'solid',
	};
	graph.addDirectedEdgeWithKey('ab', 'A', 'B', {
		...edge,
		mergedReverse: merged ? 'ba' : undefined,
	});
	graph.addDirectedEdgeWithKey('ba', 'B', 'A', {
		...edge,
		relation: relation === 'next' ? 'prerequisite' : relation,
		mergedInto: merged ? 'ab' : undefined,
	});
	const state = createWorkspaceState(200);
	state.mode = flow ? 'flow' : 'graph';
	if (renderer) {
		state.renderer = renderer;
		state.parallelEdgeStyle = 'straight';
	}
	state.forceLabels = true;
	state.labelMaxWidth = maxWidth;
	state.labelSize = 14;
	await createSvgExport({
		canvas,
		state,
		renderer: {
			runtimeGraph: graph,
			getZoomLevel: () => 100,
			getNodePosition: () => undefined,
			graphToViewportPosition: (point: GraphPosition) => point,
		} as unknown as PlanarRenderer,
		layout: {
			positions: new Map(),
			edgeIds: new Set(),
			orthogonalRoutes: new Map(),
			groupGeometries: [],
		},
		options: {
			range: 'viewport',
			background: 'transparent',
			legend: false,
			scale: 1,
			filename: 'test.svg',
		},
		isStale: () => false,
		metadataFields: [],
		metadataTypes: {},
	});
	return elements;
}

describe('SVG relationship and Flow labels', () => {
	it('uses Sigma straight routes for legacy chart preferences', async () => {
		const paths = async (kind: 'sigma' | 'g6') =>
			(await render('related', false, false, 0, kind))
				.filter((e) => e.tag === 'path' && e.attributes.d)
				.map((e) => e.attributes.d);
		const sigma = await paths('sigma');
		expect(sigma.length).toBeGreaterThan(0);
		expect(await paths('g6')).toEqual(sigma);
	});
	it.each([
		['related', 2],
		['next', 1],
	] as const)(
		'exports one merged %s path with the expected arrow directions',
		async (relation, count) => {
			const elements = await render(relation);
			const edges = elements.filter((e) => e.attributes['data-edge-id']);
			expect(edges.map((e) => e.attributes['data-edge-id'])).toEqual([
				'ab',
			]);
			const arrows = edges[0]!.children.filter((e) => e.tag === 'g');
			expect(arrows).toHaveLength(count);
			expect(arrows[0]!.attributes.transform).toBe(
				'translate(100 20) rotate(0)',
			);
			if (count === 2)
				expect(arrows[1]!.attributes.transform).toBe(
					'translate(0 20) rotate(180)',
				);
		},
	);

	it('keeps both unmerged edges and leaves ordinary Network titles intact', async () => {
		const elements = await render('related', false);
		expect(
			elements.filter((e) => e.attributes['data-edge-id']),
		).toHaveLength(2);
		expect(elements.some((e) => e.textContent === title)).toBe(true);
	});

	it('wraps ordinary Flow titles into two editable lines unless a width was specified', async () => {
		const elements = await render('related', false, true);
		const lines = elements
			.find((e) => e.attributes['data-flow-label'] === 'A')!
			.children.filter((e) => e.tag === 'text');
		expect(lines).toHaveLength(2);
		expect(lines.map((line) => line.textContent).join('')).toBe(title);
		expect(
			Number(lines[1]!.attributes.y) - Number(lines[0]!.attributes.y),
		).toBeCloseTo(16.8);
		const narrow = await render('related', false, true, 70);
		expect(narrow.some((e) => e.attributes['data-flow-label'])).toBe(false);
		expect(narrow.some((e) => e.textContent.endsWith('...'))).toBe(true);
	});
});
