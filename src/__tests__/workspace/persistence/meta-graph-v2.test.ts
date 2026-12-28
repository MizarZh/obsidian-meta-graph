import { describe, expect, it } from 'vitest';
import {
	createPersistenceContextFromV1,
	migrateV1ToV2,
	parsePersistedMetaGraphDocumentV2,
	serializeRuntimeDocumentV2,
	serializeWorkspaceStateV2,
} from '@/workspace/meta-graph-v2/codec';
import {
	createDefaultChart,
	createDefaultMetaGraphDocument,
} from '@/workspace/meta-graph-model';
import { createWorkspaceState } from '@/workspace/state/workspace-state';
import {
	getFlowBranchFade,
	isFlowSimplified,
} from '@/ui/workspace/graph-settings';
import {
	setFlowLayoutInState,
	setFlowBranchFadeInState,
	setFlowSimplifyEdgesInState,
	setAvoidLabelOverlapInState,
	setLabelMaxWidthInState,
} from '@/workspace/state/chart-settings';
import { setShowLegendInState } from '@/workspace/state/chart-settings';
import {
	analyzeWorkspaceStateChanges,
	createWorkspaceRenderBaseline,
} from '@/ui/workspace/change-tracker';
import { updateWorkspaceReferencesInState } from '@/workspace/state/reference-walker';
import {
	applyWorkspaceSession,
	createWorkspaceSessionState,
	normalizeWorkspaceSessions,
} from '@/workspace/workspace-session';

describe('Meta Graph v2 persistence', () => {
	it('keeps automatic label avoidance per chart and omits the enabled default', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		const initial = createWorkspaceState(200, 1.5, document);
		const context = createPersistenceContextFromV1(document);
		expect(initial.avoidLabelOverlap).toBe(true);
		const off = setAvoidLabelOverlapInState(initial, false);
		const saved = serializeWorkspaceStateV2(off, context);
		expect(saved.charts[0]?.display?.labels?.avoidOverlap).toBe(false);
		const parsed = parsePersistedMetaGraphDocumentV2(
			saved,
			200,
			1.5,
		).document;
		expect(parsed.charts[0]?.display.avoidLabelOverlap).toBe(false);
		expect(parsed.charts[1]?.display.avoidLabelOverlap).toBe(true);
		expect(
			serializeWorkspaceStateV2(
				setAvoidLabelOverlapInState(off, true),
				context,
			).charts[0]?.display?.labels?.avoidOverlap,
		).toBeUndefined();
	});
	it('round-trips spline routing', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		document.charts[0]!.type = 'flow';
		document.charts[0]!.display = createDefaultChart(
			'flow',
			200,
			1.5,
		).display;
		document.charts[0]!.layout.edgeStyle = 'spline';
		const saved = serializeWorkspaceStateV2(
			createWorkspaceState(200, 1.5, document),
			createPersistenceContextFromV1(document),
		);
		expect(
			parsePersistedMetaGraphDocumentV2(saved, 200, 1.5).document
				.charts[0]!.layout.edgeStyle,
		).toBe('spline');
	});
	it('stores branch fade per Flow chart and applies it only in Stable layered', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		document.charts[0]!.type = 'flow';
		const initial = createWorkspaceState(200, 1.5, document);
		expect(setFlowBranchFadeInState(initial, 0.25)).toBe(initial);
		const stable = setFlowLayoutInState(initial, 'stable-layered');
		expect(getFlowBranchFade(stable)).toBe(0);
		const enabled = setFlowBranchFadeInState(stable, 0.25);
		expect(setFlowBranchFadeInState(enabled, 0.25)).toBe(enabled);
		expect(enabled.layoutRevision).toBe(stable.layoutRevision);
		expect(enabled.projection).toBe(stable.projection);
		const saved = serializeWorkspaceStateV2(
			setFlowLayoutInState(enabled, 'elk'),
			createPersistenceContextFromV1(document),
		);
		expect(saved.charts[0]?.extensions?.['meta-graph']).toMatchObject({
			flowBranchFade: 0.25,
		});
		expect(
			saved.charts[1]?.extensions?.['meta-graph'] ?? {},
		).not.toHaveProperty('flowBranchFade');
		const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
		const restored = createWorkspaceState(200, 1.5, parsed.document);
		expect(getFlowBranchFade(restored)).toBe(0);
		const active = setFlowLayoutInState(restored, 'stable-layered');
		expect(getFlowBranchFade(active)).toBe(0.25);
		expect(getFlowBranchFade(setFlowBranchFadeInState(active, 1))).toBe(
			0.9,
		);
		const disabled = serializeWorkspaceStateV2(
			setFlowBranchFadeInState(active, 0),
			parsed.persistence,
		);
		expect(
			disabled.charts[0]?.extensions?.['meta-graph'],
		).not.toHaveProperty('flowBranchFade');
		for (const [value, expected] of [
			['0.25', 0],
			[-1, 0],
			[2, 0.9],
		] as const) {
			saved.charts[0]!.extensions = {
				'meta-graph': {
					flowLayout: 'stable-layered',
					flowBranchFade: value,
				},
			};
			const next = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
			expect(
				getFlowBranchFade(
					createWorkspaceState(200, 1.5, next.document),
				),
			).toBe(expected);
		}
	});
	it('keeps simplified links opt-in per Flow chart across layout changes', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		const graph = createWorkspaceState(200, 1.5, document);
		expect(setFlowSimplifyEdgesInState(graph, true)).toBe(graph);
		document.charts[0]!.type = 'flow';
		const initial = createWorkspaceState(200, 1.5, document);
		initial.projection = { nodes: [], edges: [], rootIds: new Set() };
		expect(isFlowSimplified(initial)).toBe(false);
		const enabled = setFlowSimplifyEdgesInState(initial, true);
		expect(enabled.projection).toBe(initial.projection);
		expect(enabled.layoutRevision).toBe(initial.layoutRevision);
		expect(setFlowSimplifyEdgesInState(enabled, true)).toBe(enabled);
		const stable = setFlowLayoutInState(enabled, 'stable-layered');
		const saved = serializeWorkspaceStateV2(
			stable,
			createPersistenceContextFromV1(document),
		);
		expect(saved.charts[0]?.extensions?.['meta-graph']).toMatchObject({
			flowSimplifyEdges: true,
			flowLayout: 'stable-layered',
		});
		expect(
			saved.charts[1]?.extensions?.['meta-graph'] ?? {},
		).not.toHaveProperty('flowSimplifyEdges');
		const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
		const restored = createWorkspaceState(200, 1.5, parsed.document);
		expect(isFlowSimplified(setFlowLayoutInState(restored, 'elk'))).toBe(
			true,
		);
		const disabled = serializeWorkspaceStateV2(
			setFlowSimplifyEdgesInState(restored, false),
			parsed.persistence,
		);
		expect(
			disabled.charts[0]?.extensions?.['meta-graph'],
		).not.toHaveProperty('flowSimplifyEdges');
		saved.charts[0]!.extensions = {
			'meta-graph': { flowSimplifyEdges: 'true' },
		};
		expect(
			parsePersistedMetaGraphDocumentV2(saved, 200, 1.5).document
				.charts[0]?.layout.flowSimplifyEdges,
		).not.toBe(true);
	});
	it.each(['elk-interactive', 'elk-fast', 'stable-layered'] as const)(
		'persists %s only in Flow extensions and defaults unknown algorithms',
		(algorithm) => {
			const document = createDefaultMetaGraphDocument(200, 1.5);
			document.charts[0]!.type = 'flow';
			document.charts[0]!.display = createDefaultChart(
				'flow',
				200,
				1.5,
			).display;
			document.charts[0]!.layout.flowLayout = algorithm;
			const saved = serializeWorkspaceStateV2(
				createWorkspaceState(200, 1.5, document),
				createPersistenceContextFromV1(document),
			);
			expect(saved.charts[0]!.extensions?.['meta-graph']).toMatchObject({
				flowLayout: algorithm,
			});
			const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
			expect(parsed.document.charts[0]!.layout.flowLayout).toBe(
				algorithm,
			);
			expect(
				parsed.document.charts[0]!.layout.manual?.nodes ?? {},
			).toEqual({});
			saved.charts[0]!.extensions = {
				'meta-graph': { flowLayout: 'unknown' },
			};
			expect(
				parsePersistedMetaGraphDocumentV2(saved, 200, 1.5).document
					.charts[0]!.layout.flowLayout ?? 'elk',
			).toBe('elk');
			parsed.document.charts[0]!.layout.flowLayout = 'elk';
			const reset = serializeWorkspaceStateV2(
				createWorkspaceState(200, 1.5, parsed.document),
				parsed.persistence,
			);
			expect(reset.charts[0]!.extensions?.['meta-graph']).toBeUndefined();
		},
	);
	it('round-trips the Network algorithm through extensions with a safe default', () => {
		for (const algorithm of ['multilevel-stress', 'force-atlas'] as const) {
			const document = createDefaultMetaGraphDocument(200, 1.5);
			document.charts[0]!.layout.networkLayout = algorithm;
			const saved = serializeWorkspaceStateV2(
				createWorkspaceState(200, 1.5, document),
				createPersistenceContextFromV1(document),
			);
			const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
			expect(
				parsed.document.charts[0]!.layout.networkLayout ??
					'force-atlas',
			).toBe(algorithm);
			expect(
				parsed.document.charts[0]!.layout.manual?.nodes ?? {},
			).toEqual({});
			if (algorithm === 'multilevel-stress') {
				expect(
					saved.charts[0]!.extensions?.['meta-graph'],
				).toMatchObject({ networkLayout: 'multilevel-stress' });
				saved.charts[0]!.extensions = {
					'meta-graph': { networkLayout: 'unknown' },
				};
				const unknown = parsePersistedMetaGraphDocumentV2(
					saved,
					200,
					1.5,
				);
				expect(
					unknown.document.charts[0]!.layout.networkLayout ??
						'force-atlas',
				).toBe('force-atlas');
			} else
				expect(
					saved.charts[0]!.extensions?.['meta-graph'],
				).toBeUndefined();
		}
	});
	it('round-trips Stable through the extension without saving coordinates', () => {
		for (const enabled of [true, false]) {
			const document = createDefaultMetaGraphDocument(200, 1.5);
			document.charts[0]!.layout.stableLayout = enabled;
			const saved = serializeWorkspaceStateV2(
				createWorkspaceState(200, 1.5, document),
				createPersistenceContextFromV1(document),
			);
			const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
			expect(parsed.document.charts[0]!.layout.stableLayout).toBe(
				enabled ? true : undefined,
			);
			expect(
				parsed.document.charts[0]!.layout.manual?.nodes ?? {},
			).toEqual({});
		}
	});
	it('round-trips per-chart relationship expansion, including disabled field choices', () => {
		for (const enabled of [true, false]) {
			const document = createDefaultMetaGraphDocument(200, 1.5);
			const expansion = {
				enabled,
				showBadges: false,
				allFields: false,
				fields: ['related', 'custom'],
				fieldRules: [
					{
						field: 'related',
						direction: 'outgoing' as const,
						depth: 1,
					},
					{
						field: 'custom',
						direction: 'incoming' as const,
						depth: 3,
					},
				],
				direction: 'incoming' as const,
				depth: 2,
			};
			document.charts[0]!.query.relationExpansion = expansion;
			const saved = serializeWorkspaceStateV2(
				createWorkspaceState(200, 1.5, document),
				createPersistenceContextFromV1(document),
			);
			const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
			expect(parsed.document.charts[0]?.query.relationExpansion).toEqual(
				expansion,
			);
			expect(
				parsed.document.charts[1]?.query.relationExpansion,
			).toBeUndefined();
		}
	});

	it('persists legend visibility without a graph rebuild and defaults old charts to visible', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		const initial = createWorkspaceState(200, 1.5, document);
		expect(initial.showLegend).toBe(true);
		const state = setShowLegendInState(initial, false);
		expect(state.showLegend).toBe(false);
		expect(setShowLegendInState(state, false)).toBe(state);
		expect(
			analyzeWorkspaceStateChanges(
				state,
				initial,
				createWorkspaceRenderBaseline(initial),
			),
		).toMatchObject({ shouldRebuild: false, forceLayout: false });
		for (const current of [state, setShowLegendInState(state, true)]) {
			const saved = serializeWorkspaceStateV2(
				current,
				createPersistenceContextFromV1(document),
			);
			const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
			expect(
				createWorkspaceState(200, 1.5, parsed.document).showLegend,
			).toBe(current.showLegend);
		}
	});

	it('round-trips label length and defaults old charts to unlimited', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		const initial = createWorkspaceState(200, 1.5, document);
		expect(initial.labelMaxWidth).toBe(0);
		const state = setLabelMaxWidthInState(initial, 24);
		const saved = serializeWorkspaceStateV2(
			state,
			createPersistenceContextFromV1(document),
		);
		const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
		expect(
			createWorkspaceState(200, 1.5, parsed.document).labelMaxWidth,
		).toBe(24);
		expect(
			parsed.document.charts.find(
				(chart) => chart.id === state.activeChartId,
			)?.display.labelMaxWidth,
		).toBe(24);
		expect(initial.labelMaxWidth).toBe(0);
	});
	it.each([
		'graph',
		'free',
		'flow',
		'arc',
		'hierarchical-edge-bundling',
	] as const)(
		'round-trips G6 for %s through the namespaced chart extension',
		(type) => {
			const document = createDefaultMetaGraphDocument(200, 1.5);
			const chart = document.charts[0];
			if (!chart) throw new Error('Expected default chart.');
			chart.renderer = 'g6';
			chart.type = type;
			chart.display = createDefaultChart(type, 200, 1.5).display;
			const context = createPersistenceContextFromV1(document);
			context.chartExtensions = {
				[chart.id]: {
					'meta-graph': { retained: true },
					vendor: { enabled: true },
				},
			};
			const state = createWorkspaceState(200, 1.5, document);

			const saved = serializeWorkspaceStateV2(state, context);
			expect(saved.charts[0]?.extensions).toEqual({
				'meta-graph': { retained: true, renderer: 'g6' },
				vendor: { enabled: true },
			});

			const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
			expect(parsed.document.charts[0]?.renderer).toBe('g6');
			const restored = createWorkspaceState(200, 1.5, parsed.document);
			expect(restored.renderer).toBe('g6');
			const edited = serializeWorkspaceStateV2(
				{ ...restored, labelSize: restored.labelSize + 1 },
				parsed.persistence,
			);
			expect(edited.charts[0]?.extensions).toEqual(
				saved.charts[0]?.extensions,
			);

			const sigmaState = createWorkspaceState(200, 1.5, parsed.document);
			const sigmaChart = sigmaState.charts[0];
			if (!sigmaChart) throw new Error('Expected parsed chart.');
			sigmaChart.renderer = 'sigma';
			const resaved = serializeWorkspaceStateV2(
				{ ...sigmaState, renderer: 'sigma' },
				parsed.persistence,
			);
			expect(resaved.charts[0]?.extensions).toEqual({
				'meta-graph': { retained: true },
				vendor: { enabled: true },
			});
		},
	);

	it('round-trips label zoom scaling', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		const chart = document.charts[0];
		if (!chart) throw new Error('Expected default chart.');
		chart.display.scaleLabelsWithZoom = true;
		const context = createPersistenceContextFromV1(document);
		const state = createWorkspaceState(200, 1.5, document);

		const saved = serializeWorkspaceStateV2(state, context);
		expect(saved.charts[0]?.display.labels?.scaleWithZoom).toBe(true);

		const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
		expect(parsed.document.charts[0]?.display.scaleLabelsWithZoom).toBe(
			true,
		);
	});

	it('ignores obsolete label colors without overriding theme profiles', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		const context = createPersistenceContextFromV1(document);
		const saved = serializeRuntimeDocumentV2(document, context);
		const chart = saved.charts[0];
		if (!chart) throw new Error('Expected default chart.');
		chart.display.labels = {
			color: '#123456',
			backgroundOpacity: 0.4,
		};

		const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
		const display = parsed.document.charts[0]?.display;
		expect(display?.labelLightTextColor).toBe('#111111');
		expect(display?.labelDarkTextColor).toBe('#ffffff');
		expect(display?.labelLightBackgroundOpacity).toBe(0.82);
		expect(display?.labelDarkBackgroundOpacity).toBe(0.62);

		const resaved = serializeRuntimeDocumentV2(
			parsed.document,
			parsed.persistence,
		);
		expect(resaved.charts[0]?.display.labels?.color).toBeUndefined();
		expect(
			resaved.charts[0]?.display.labels?.backgroundOpacity,
		).toBeUndefined();
	});

	it('migrates v1 into one canonical v2 representation', () => {
		const v1 = createDefaultMetaGraphDocument(200, 1.5);
		const chart = v1.charts[0];
		if (!chart) throw new Error('Expected default chart.');
		const flowChart = v1.charts.find((item) => item.type === 'flow');
		if (!flowChart) throw new Error('Expected default Flow chart.');
		v1.activeChart = chart.id;
		v1.connectionFieldSpecs = [
			{ id: 'leads-to:directed', field: 'leads-to', mode: 'directed' },
			{ id: 'leads-to:reverse', field: 'leads-to', mode: 'reverse' },
		];
		v1.activeConnectionFieldSpecId = 'leads-to:reverse';
		v1.dock.notes = [{ id: 'old-pin-id', path: 'Projects/Index.md' }];
		v1.dock.templates = [
			{
				id: 'concept',
				label: 'Concept',
				templatePath: 'Templates/Concept.md',
				targetFolder: 'Notes',
				defaultGroupId: 'concepts',
			},
		];
		chart.source = 'curated';
		flowChart.layout.edgeStyle = 'bundled';
		flowChart.layout.cornerRadius = 18;
		chart.query.folders = ['Projects'];
		chart.query.tags = ['concept'];
		chart.curated.files = [{ path: 'Projects/Index.md', hidden: true }];
		chart.grouping.groups = [
			{
				id: 'concepts',
				name: 'Concepts',
				color: '#7c6ff0',
				mode: 'manual',
				shape: 'rectangle',
				padding: 0.32,
			},
		];
		chart.grouping.overrides = { 'Projects/Index.md': 'concepts' };
		chart.layout.manual = { nodes: {}, groups: [], groupFrames: {} };
		chart.layout.manual.nodes['Projects/Index.md'] = {
			x: 1.23456,
			y: -0.0004,
		};
		chart.layout.manual.groupFrames = {
			concepts: { x: 0, y: 1, width: 4, height: 3 },
		};

		const v2 = migrateV1ToV2(v1, 200, 1.5);
		const savedChart = v2.charts[0];
		const savedFlowChart = v2.charts.find((item) => item.type === 'flow');
		if (!savedChart || !savedFlowChart || savedFlowChart.type !== 'flow') {
			throw new Error('Expected migrated charts.');
		}

		expect(v2.defaultChart).toBe(chart.id);
		expect(v2.connections).toEqual({
			default: 'leads-to:reverse',
			fields: [
				{ property: 'leads-to', mode: 'directed' },
				{ property: 'leads-to', mode: 'reverse' },
			],
		});
		expect(v2.resources.pinnedNotes).toEqual(['Projects/Index.md']);
		expect(v2.resources.templates?.[0]).toEqual({
			id: 'concept',
			label: 'Concept',
			template: 'Templates/Concept.md',
			targetFolder: 'Notes',
		});
		expect(savedChart?.content.source).toBe('curated');
		expect(savedChart?.content.query?.filter?.children).toHaveLength(2);
		expect(savedChart?.layout).not.toHaveProperty('engine');
		expect(savedChart?.layout).not.toHaveProperty('positions');
		expect(savedFlowChart.layout.edgeStyle).toBe('bundled');
		expect(savedFlowChart.layout.cornerRadius).toBe(18);
		expect(savedChart?.content).not.toHaveProperty('curated');
		expect(savedChart?.nodes?.['Projects/Index.md']).toEqual({
			curated: true,
			hidden: true,
			x: 1.235,
			y: 0,
			group: 'concepts',
		});
		expect(savedChart).not.toHaveProperty('groupAssignments');
		expect(savedChart?.groups?.[0]?.frame).toEqual({
			x: 0,
			y: 1,
			width: 4,
			height: 3,
		});
		expect(savedChart?.templateOverrides).toEqual({
			concept: { defaultGroup: 'concepts' },
		});
	});

	it('round-trips a normalized v2 document', () => {
		const migrated = migrateV1ToV2(
			createDefaultMetaGraphDocument(200, 1.5),
			200,
			1.5,
		);
		const parsed = parsePersistedMetaGraphDocumentV2(migrated, 200, 1.5);
		const saved = serializeRuntimeDocumentV2(
			parsed.document,
			parsed.persistence,
		);

		expect(migrated.connections).toEqual({});
		expect(migrated.resources).toEqual({});
		expect(migrated.charts[0]).not.toHaveProperty('groups');
		expect(migrated.charts[0]).not.toHaveProperty('style');
		expect(migrated.charts[0]?.layout).toEqual({});
		expect(saved).toEqual(migrated);
	});

	it('round-trips paired connection metadata properties', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		document.connectionFieldSpecs = [
			{
				id: 'prerequisite:paired:next',
				field: 'prerequisite',
				mode: 'paired',
				reverseField: 'next',
			},
		];
		document.connectionFields = ['prerequisite', 'next'];
		document.activeConnectionField = 'prerequisite';
		document.activeConnectionFieldSpecId = 'prerequisite:paired:next';
		const context = createPersistenceContextFromV1(document);

		const saved = serializeRuntimeDocumentV2(document, context);
		expect(saved.connections).toEqual({
			default: 'prerequisite:paired:next',
			fields: [
				{
					property: 'prerequisite',
					mode: 'paired',
					reverseProperty: 'next',
				},
			],
		});

		const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
		expect(parsed.document.connectionFieldSpecs).toEqual(
			document.connectionFieldSpecs,
		);
	});

	it('shows every configured relation when chart relations are omitted', () => {
		const v2 = migrateV1ToV2(
			createDefaultMetaGraphDocument(200, 1.5),
			200,
			1.5,
		);
		const chart = v2.charts[0];
		if (!chart) throw new Error('Expected default chart.');
		const parsed = parsePersistedMetaGraphDocumentV2(
			{
				...v2,
				connections: {
					fields: [{ property: 'up', mode: 'directed' }],
				},
				charts: [
					{
						...chart,
						content: {
							...chart.content,
							query: { includeIsolated: true },
						},
					},
				],
			},
			200,
			1.5,
		);

		expect(parsed.document.charts[0]?.query.relations).toEqual([]);
	});

	it('preserves shared and per-view root filter modes', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		const chart = document.charts[0];
		if (!chart) throw new Error('Expected default chart.');
		document.globalQuery.filterRoot = {
			id: 'shared-runtime-root',
			kind: 'group',
			mode: 'any',
			children: [
				{
					id: 'shared-condition',
					kind: 'condition',
					field: 'file.tags',
					operator: 'has-tag',
					value: 'shared',
				},
			],
		};
		chart.query.filterRoot = {
			id: 'view-runtime-root',
			kind: 'group',
			mode: 'none',
			children: [
				{
					id: 'view-condition',
					kind: 'condition',
					field: 'file.folder',
					operator: 'in-folder',
					value: 'Archive',
				},
			],
		};
		const context = createPersistenceContextFromV1(document);

		const saved = serializeRuntimeDocumentV2(document, context);
		expect(saved.shared.filters.nodes?.mode).toBe('any');
		expect(saved.charts[0]?.content.query?.filter?.mode).toBe('none');

		const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
		expect(parsed.document.globalQuery.filterRoot?.mode).toBe('any');
		expect(parsed.document.charts[0]?.query.filterRoot?.mode).toBe('none');
		expect(
			serializeRuntimeDocumentV2(parsed.document, parsed.persistence),
		).toEqual(saved);
	});

	it('preserves manual Flow groups during migration', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		const flow = document.charts.find((chart) => chart.type === 'flow');
		if (!flow) throw new Error('Expected Flow chart.');
		flow.grouping.groups = [
			{
				id: 'legacy-flow-group',
				name: 'Legacy Flow group',
				color: '#7c6ff0',
				mode: 'manual',
				shape: 'auto',
				padding: 0.32,
			},
		];

		const migrated = migrateV1ToV2(document, 200, 1.5);
		const savedFlow = migrated.charts.find(
			(chart) => chart.type === 'flow',
		);

		expect(savedFlow?.groups?.[0]).toMatchObject({
			id: 'legacy-flow-group',
			mode: 'manual',
		});
	});

	it('keeps personal session changes out of the shared document', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		const context = createPersistenceContextFromV1(document);
		const state = createWorkspaceState(200, 1.5, document);
		const before = serializeWorkspaceStateV2(state, context);
		const activeChart = state.charts[0];
		if (!activeChart) throw new Error('Expected active chart.');
		const after = serializeWorkspaceStateV2(
			{
				...state,
				activeChartId: state.charts[1]?.id ?? state.activeChartId,
				activeConnectionField: 'personal-field',
				activeConnectionFieldSpecId: 'personal-field:reverse',
				dock: {
					...state.dock,
					dockWidth: 999,
					curatedPanelWidth: 777,
					focusOnSelect: false,
				},
				charts: state.charts.map((chart) =>
					chart.id === activeChart.id
						? {
								...chart,
								presentation: {
									...chart.presentation,
									dockWidth: 999,
									showFilters: false,
								},
								display: {
									...chart.display,
									showFilters: false,
								},
							}
						: chart,
				),
			},
			context,
		);

		expect(after).toEqual(before);
	});

	it('merges curated placements when serializing workspace state', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		const chart = document.charts[0];
		if (!chart) throw new Error('Expected active chart.');
		chart.source = 'curated';
		chart.curated.files = [{ path: 'Curated/Placed.md', hidden: true }];
		chart.layout.manual = {
			nodes: { 'Curated/Placed.md': { x: 2.34567, y: -1.23456 } },
			groups: [],
			groupFrames: {},
		};
		const context = createPersistenceContextFromV1(document);
		const state = createWorkspaceState(200, 1.5, document);

		const saved = serializeWorkspaceStateV2(state, context);

		expect(saved.charts[0]?.nodes).toEqual({
			'Curated/Placed.md': {
				curated: true,
				hidden: true,
				x: 2.346,
				y: -1.235,
			},
		});
		expect(saved.charts[0]?.layout).not.toHaveProperty('positions');
	});

	it('applies per-chart local session state without changing shared defaults', () => {
		const migrated = migrateV1ToV2(
			createDefaultMetaGraphDocument(200, 1.5),
			200,
			1.5,
		);
		const parsed = parsePersistedMetaGraphDocumentV2(migrated, 200, 1.5);
		const targetChart = parsed.document.charts[1];
		if (!targetChart) throw new Error('Expected a second chart.');
		const sessionDocument = applyWorkspaceSession(
			parsed.document,
			parsed.persistence,
			{
				activeChart: targetChart.id,
				charts: {
					[targetChart.id]: {
						showFilters: false,
						dockWidth: 444,
						focusOnSelect: false,
					},
				},
			},
		);
		const state = createWorkspaceState(200, 1.5, sessionDocument);

		expect(state.activeChartId).toBe(targetChart.id);
		expect(state.dock.dockWidth).toBe(444);
		expect(state.dock.focusOnSelect).toBe(false);
		const savedSession = createWorkspaceSessionState(state, {
			rightPanelTab: 'templates',
			dockOpen: false,
			curatedPanelOpen: true,
			connectionOpen: false,
			connectionLayout: 'wrap',
		});
		expect(savedSession.charts?.[targetChart.id]).toMatchObject({
			showFilters: false,
			dockWidth: 444,
			focusOnSelect: false,
		});
		expect(savedSession.shell).toEqual({
			rightPanelTab: 'templates',
			dockOpen: false,
			curatedPanelOpen: true,
			connectionOpen: false,
			connectionLayout: 'wrap',
		});
		expect(serializeWorkspaceStateV2(state, parsed.persistence)).toEqual(
			migrated,
		);
	});

	it('preserves curated and query configurations across source switches', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		const chart = document.charts[0];
		if (!chart) throw new Error('Expected default chart.');
		chart.query.roots = ['Query/Root.md'];
		chart.query.depth = 4;
		chart.curated.files = [{ path: 'Curated/Note.md', hidden: true }];
		chart.layout.manual = {
			nodes: { 'Query/Result.md': { x: 0.42, y: -1.08 } },
			groups: [],
			groupFrames: {},
		};
		chart.source = 'curated';
		const context = createPersistenceContextFromV1(document);

		const curated = serializeRuntimeDocumentV2(document, context);
		chart.source = 'query';
		const query = serializeRuntimeDocumentV2(document, context);

		expect(curated.charts[0]?.content).toMatchObject({
			source: 'curated',
			query: { roots: ['Query/Root.md'], traversal: { depth: 4 } },
		});
		expect(curated.charts[0]?.nodes).toEqual({
			'Curated/Note.md': { curated: true, hidden: true },
			'Query/Result.md': { x: 0.42, y: -1.08 },
		});
		expect(query.charts[0]?.content).toMatchObject({
			source: 'query',
			query: { roots: ['Query/Root.md'], traversal: { depth: 4 } },
		});
		expect(query.charts[0]?.nodes).toEqual(curated.charts[0]?.nodes);
	});

	it('round-trips query positions and cube face assignments through nodes', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		const chart = document.charts[0];
		if (!chart) throw new Error('Expected default chart.');
		chart.type = 'cube';
		chart.source = 'query';
		chart.layout.engine = 'cube-3d';
		chart.layout.manual = {
			nodes: {
				'Query/Cube.md': {
					x: 1.25,
					y: -0.5,
					groupId: 'cube-front',
				},
			},
			groups: [
				{
					id: 'cube-front',
					name: 'Front',
					color: '#7c6ff0',
					mode: 'manual',
					shape: 'rectangle',
					padding: 0.32,
					x: -1,
					y: -1,
					width: 2,
					height: 2,
				},
			],
			groupFrames: {},
		};
		const context = createPersistenceContextFromV1(document);

		const saved = serializeRuntimeDocumentV2(document, context);
		const persistedChart = saved.charts[0];
		expect(persistedChart?.nodes).toEqual({
			'Query/Cube.md': { x: 1.25, y: -0.5, group: 'cube-front' },
		});
		expect(persistedChart?.groups?.[0]).not.toHaveProperty('mode');
		const parsed = parsePersistedMetaGraphDocumentV2(saved, 200, 1.5);
		expect(
			parsed.document.charts[0]?.layout.manual?.nodes['Query/Cube.md'],
		).toEqual({ x: 1.25, y: -0.5 });
		expect(
			parsed.document.charts[0]?.grouping.overrides['Query/Cube.md'],
		).toBe('cube-front');
		expect(parsed.document.charts[0]?.grouping.groups).toHaveLength(6);
		expect(
			parsed.document.charts[0]?.grouping.groups.every(
				(group) => group.mode === 'system',
			),
		).toBe(true);
		expect(
			serializeRuntimeDocumentV2(parsed.document, parsed.persistence),
		).toEqual(saved);
	});

	it('normalizes local session data independently from the shared document', () => {
		expect(
			normalizeWorkspaceSessions({
				'path:Graph.md': {
					activeChart: 42,
					charts: {
						map: {
							dockWidth: 900,
							curatedPanelWidth: 'bad',
							focusOnSelect: false,
						},
					},
					shell: {
						rightPanelTab: 'unknown',
						dockOpen: false,
						connectionLayout: 'wrap',
					},
				},
			}),
		).toEqual({
			'path:Graph.md': {
				charts: {
					map: { dockWidth: 520, focusOnSelect: false },
				},
				shell: { dockOpen: false, connectionLayout: 'wrap' },
			},
		});
	});

	it('opens compatible future documents read-only', () => {
		const v2 = migrateV1ToV2(
			createDefaultMetaGraphDocument(200, 1.5),
			200,
			1.5,
		);
		const chart = v2.charts[0];
		if (!chart) throw new Error('Expected default chart.');
		const future = {
			...v2,
			charts: [
				{
					...chart,
					layout: { ...chart.layout, futureLayoutOption: true },
				},
			],
		};
		const parsed = parsePersistedMetaGraphDocumentV2(future, 200, 1.5, {
			sourceVersion: 3,
			readOnly: true,
		});

		expect(parsed.persistence.sourceVersion).toBe(3);
		expect(parsed.persistence.readOnly).toBe(true);
		expect(() =>
			parsePersistedMetaGraphDocumentV2(future, 200, 1.5),
		).toThrow('futureLayoutOption is invalid');
	});

	it('rejects invalid v2 references', () => {
		const v2 = migrateV1ToV2(
			createDefaultMetaGraphDocument(200, 1.5),
			200,
			1.5,
		);

		expect(() =>
			parsePersistedMetaGraphDocumentV2(
				{ ...v2, defaultChart: 'missing' },
				200,
				1.5,
			),
		).toThrow('defaultChart does not exist');

		const chart = v2.charts[0];
		if (!chart) throw new Error('Expected default chart.');
		expect(() =>
			parsePersistedMetaGraphDocumentV2(
				{
					...v2,
					charts: [
						{
							...chart,
							templateOverrides: {
								missing: { defaultGroup: 'missing' },
							},
						},
					],
				},
				200,
				1.5,
			),
		).toThrow('references a missing template');

		expect(() =>
			parsePersistedMetaGraphDocumentV2(
				{
					...v2,
					connections: {
						fields: [{ property: 'leads-to', mode: 'sideways' }],
					},
				},
				200,
				1.5,
			),
		).toThrow('has an invalid mode');

		expect(() =>
			parsePersistedMetaGraphDocumentV2(
				{
					...v2,
					charts: [
						{
							...chart,
							nodes: { 'Note.md': { x: 1 } },
						},
					],
				},
				200,
				1.5,
			),
		).toThrow('must define x and y together');

		expect(() =>
			parsePersistedMetaGraphDocumentV2(
				{
					...v2,
					charts: [
						{
							...chart,
							nodes: { 'Note.md': { group: 'missing' } },
						},
					],
				},
				200,
				1.5,
			),
		).toThrow('group references a missing group');

		expect(() =>
			parsePersistedMetaGraphDocumentV2(
				{
					...v2,
					charts: [
						{
							...chart,
							content: {
								...chart.content,
								curated: { notes: [{ path: 'Old.md' }] },
							},
						},
					],
				},
				200,
				1.5,
			),
		).toThrow('content.curated is invalid');

		const manualGroup = {
			id: 'manual-group',
			name: 'Manual group',
			color: '#7c6ff0',
			mode: 'manual',
			shape: 'auto',
			padding: 0.32,
		};
		expect(() =>
			parsePersistedMetaGraphDocumentV2(
				{
					...v2,
					charts: [
						{
							...chart,
							type: 'flow',
							groups: [manualGroup],
						},
					],
				},
				200,
				1.5,
			),
		).not.toThrow();

		expect(() =>
			parsePersistedMetaGraphDocumentV2(
				{
					...v2,
					charts: [
						{
							...chart,
							type: 'cube',
							groups: [{ ...manualGroup, id: 'cube-front' }],
						},
					],
				},
				200,
				1.5,
			),
		).toThrow('mode is invalid for Cube system groups');

		expect(() =>
			parsePersistedMetaGraphDocumentV2(
				{
					...v2,
					charts: [
						{
							...chart,
							type: 'arc',
							nodes: {
								'Note.md': { group: 'rule-group' },
							},
							groups: [
								{
									...manualGroup,
									id: 'rule-group',
									mode: 'rule',
								},
							],
						},
					],
				},
				200,
				1.5,
			),
		).not.toThrow();
	});

	it('renames every typed file reference together', () => {
		const document = createDefaultMetaGraphDocument(200, 1.5);
		const chart = document.charts[0];
		if (!chart) throw new Error('Expected graph chart.');
		chart.layout.manual = { nodes: {}, groups: [], groupFrames: {} };
		document.activeChart = chart.id;
		document.dock.notes = [{ id: 'pin', path: 'Old/Note.md' }];
		document.dock.templates = [
			{
				id: 'template',
				label: 'Template',
				templatePath: 'Old/Template.md',
				targetFolder: 'Old',
			},
		];
		chart.query.roots = ['Old/Note.md'];
		chart.query.filterRoot = {
			id: 'root',
			kind: 'group',
			mode: 'all',
			children: [
				{
					id: 'path',
					kind: 'condition',
					field: 'file.path',
					operator: 'is',
					value: 'Old/Note.md',
				},
			],
		};
		chart.curated.files = [{ path: 'Old/Note.md' }];
		chart.layout.manual.nodes = { 'Old/Note.md': { x: 1, y: 2 } };
		chart.grouping.overrides = { 'Old/Note.md': null };
		const state = createWorkspaceState(200, 1.5, document);

		const result = updateWorkspaceReferencesInState(state, 'Old', 'New');
		const updated = result.state.charts[0];

		expect(result.changed).toBe(true);
		expect(updated?.query.roots).toEqual(['New/Note.md']);
		expect(updated?.query.filterRoot?.children[0]).toMatchObject({
			value: 'New/Note.md',
		});
		expect(updated?.curated.files[0]?.path).toBe('New/Note.md');
		expect(updated?.layout.manual?.nodes).toHaveProperty('New/Note.md');
		expect(updated?.grouping.overrides).toHaveProperty('New/Note.md');
		expect(result.state.dock.notes[0]?.path).toBe('New/Note.md');
		expect(result.state.dock.templates[0]).toMatchObject({
			templatePath: 'New/Template.md',
			targetFolder: 'New',
		});
		const saved = serializeWorkspaceStateV2(
			result.state,
			createPersistenceContextFromV1(document),
		);
		expect(saved.charts[0]?.nodes).toHaveProperty('New/Note.md');
		expect(saved.charts[0]?.nodes).not.toHaveProperty('Old/Note.md');
	});
});
