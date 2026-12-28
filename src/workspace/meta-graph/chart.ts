import {
	clampUnitInterval,
	clampCubeFaceOpacity,
	clampCubeSize,
} from '@/workspace/meta-graph/chart-parameters';
import { normalizeNodeBadges } from '@/workspace/meta-graph/node-badges';
import {
	createOverlayLayout,
	normalizeOverlayLayout,
} from '@/workspace/meta-graph/overlay-layout';
import { supportsPlanarRenderer } from '@/core/types';
import { normalizeTimeline } from '@/graph/timeline';
import { normalizeLabelMaxWidth } from '@/graph/label-text';
import type {
	ChartSource,
	GlobalStyleConfig,
	MetaGraphChart,
	ThreeLabelResolution,
	ViewMode,
} from '@/core/types';
import { normalizeGroupFrameForShape } from '@/layouts/group-shape';
import { getChartTypeName } from '@/core/chart-types';
import {
	DEFAULT_CUBE_FREE_CAMERA,
	DEFAULT_CUBE_FACE_OPACITY,
	DEFAULT_CUBE_SIZE,
	DEFAULT_FORCE_LABELS,
	DEFAULT_LABEL_BOLD,
	DEFAULT_LABEL_ITALIC,
	DEFAULT_LABEL_DARK_BACKGROUND_COLOR,
	DEFAULT_LABEL_DARK_BACKGROUND_OPACITY,
	DEFAULT_LABEL_DARK_TEXT_COLOR,
	DEFAULT_LABEL_DENSITY,
	DEFAULT_LABEL_LIGHT_BACKGROUND_COLOR,
	DEFAULT_LABEL_LIGHT_BACKGROUND_OPACITY,
	DEFAULT_LABEL_LIGHT_TEXT_COLOR,
	DEFAULT_LABEL_OFFSET,
	DEFAULT_LABEL_POSITION,
	DEFAULT_LABEL_SIZE,
	DEFAULT_SCALE_LABELS_WITH_ZOOM,
	DEFAULT_THREE_LABEL_RESOLUTION,
} from '@/workspace/meta-graph/constants';
import {
	createDefaultCuratedWorkspace,
	normalizeCuratedWorkspace,
} from '@/workspace/meta-graph/curated';
import { hydrateCuratedManualLayout } from '@/workspace/meta-graph/curated-layout';
import {
	createDefaultChartGrouping,
	normalizeChartGrouping,
} from '@/workspace/meta-graph/grouping';
import {
	CUBE_FACE_GROUP_DEFINITIONS,
	normalizeCubeGroupDefinitions,
} from '@/workspace/state/manual-layout/cube-layout';
import {
	createDefaultLayout,
	normalizeLayout,
} from '@/workspace/meta-graph/layout';
import {
	createDefaultQuery,
	normalizeQuery,
} from '@/workspace/meta-graph/query';
import {
	createDefaultGlobalStyle,
	normalizeLinkStyleOverrides,
	normalizeLinkStyleRules,
	normalizeNodeStyleOverrides,
	normalizeNodeStyleRules,
	normalizePlainLinkStyleOverrides,
	normalizeUnresolvedNodeStyleOverrides,
	normalizeUnresolvedLinkStyleOverrides,
	readBaseLinkStyleRule,
	readBaseNodeStyleRule,
} from '@/workspace/meta-graph/style';
import {
	isRecord,
	readBoolean,
	readFiniteNumber,
	readLabelPosition,
} from '@/workspace/meta-graph/utils';

export function createDefaultChart(
	type: ViewMode,
	maxNodes: number,
	fadeDistance: number,
	existingCharts: MetaGraphChart[] = [],
): MetaGraphChart {
	const baseId = getDefaultChartId(type);
	const id = createUniqueChartId(baseId, existingCharts);
	const name = createUniqueChartName(getChartTypeName(type), existingCharts);
	return {
		id,
		name,
		type,
		renderer: 'sigma',
		source: 'query',
		query: createDefaultQuery(maxNodes),
		curated: createDefaultCuratedWorkspace(),
		grouping:
			type === 'cube'
				? {
						groups: CUBE_FACE_GROUP_DEFINITIONS.map((group) => ({
							...group,
						})),
						overrides: {},
					}
				: createDefaultChartGrouping(),
		layout: createDefaultLayout(type),
		display: {
			fadeDistance,
			labelSize: DEFAULT_LABEL_SIZE,
			scaleLabelsWithZoom: DEFAULT_SCALE_LABELS_WITH_ZOOM,
			threeLabelResolution: DEFAULT_THREE_LABEL_RESOLUTION,
			labelBold: DEFAULT_LABEL_BOLD,
			labelItalic: DEFAULT_LABEL_ITALIC,
			labelPosition: DEFAULT_LABEL_POSITION,
			labelOffset: DEFAULT_LABEL_OFFSET,
			labelMaxWidth: 0,
			labelLightTextColor: DEFAULT_LABEL_LIGHT_TEXT_COLOR,
			labelLightBackgroundColor: DEFAULT_LABEL_LIGHT_BACKGROUND_COLOR,
			labelLightBackgroundOpacity: DEFAULT_LABEL_LIGHT_BACKGROUND_OPACITY,
			labelDarkTextColor: DEFAULT_LABEL_DARK_TEXT_COLOR,
			labelDarkBackgroundColor: DEFAULT_LABEL_DARK_BACKGROUND_COLOR,
			labelDarkBackgroundOpacity: DEFAULT_LABEL_DARK_BACKGROUND_OPACITY,
			labelDensity: DEFAULT_LABEL_DENSITY,
			mergeReciprocalEdges: false,
			parallelEdgeStyle: type === 'graph' ? 'curve' : 'straight',
			cubeFaceOpacity: DEFAULT_CUBE_FACE_OPACITY,
			cubeSize: DEFAULT_CUBE_SIZE,
			cubeFreeCamera: DEFAULT_CUBE_FREE_CAMERA,
			nodeBadges: normalizeNodeBadges(undefined),
			showLegend: true,
			showMinimap: false,
			showTrace: false,
			overlayLayout: createOverlayLayout(),
			timeline: normalizeTimeline(),
			forceLabels: DEFAULT_FORCE_LABELS,
			avoidLabelOverlap: true,
			enableForceLayout: false,
			showInspector: true,
			showFilters: true,
		},
		presentation: {
			showInspector: true,
			showFilters: true,
			dockWidth: 280,
			curatedPanelWidth: 300,
			focusOnSelect: true,
		},
		templateOverrides: {},
		style: {
			nodeOverrides: {},
			unresolvedNodeOverrides: {},
			linkOverrides: {},
			plainLinkOverrides: {},
			unresolvedLinkOverrides: {},
			nodeRules: [],
			linkRules: [],
		},
	};
}

export function createDefaultCharts(
	maxNodes: number,
	fadeDistance: number,
): MetaGraphChart[] {
	const graph = createDefaultChart('graph', maxNodes, fadeDistance);
	const flow = createDefaultChart('flow', maxNodes, fadeDistance, [graph]);
	const arc = createDefaultChart('arc', maxNodes, fadeDistance, [
		graph,
		flow,
	]);
	return [graph, flow, arc];
}

export function normalizeChart(
	value: unknown,
	index: number,
	maxNodes: number,
	fadeDistance: number,
	globalStyle: GlobalStyleConfig = createDefaultGlobalStyle(),
): MetaGraphChart {
	const record = isRecord(value) ? value : {};
	const type = readViewMode(record.type);
	const fallback = createDefaultChart(type, maxNodes, fadeDistance);
	const source = normalizeChartSource(record.source);
	const styleRecord = isRecord(record.style) ? record.style : {};
	const legacyNodeBase = readBaseNodeStyleRule(styleRecord.nodeRules);
	const legacyLinkBase = readBaseLinkStyleRule(styleRecord.linkRules);
	const display = isRecord(record.display) ? record.display : {};
	const presentation = isRecord(record.presentation)
		? record.presentation
		: {};
	const id =
		typeof record.id === 'string' && record.id.trim()
			? record.id.trim()
			: `${fallback.id}-${index + 1}`;
	const curated = normalizeCuratedWorkspace(
		record.curated ?? record.workspace,
	);
	const normalizedLayout = normalizeLayout(
		record.layout,
		fallback.layout,
		type,
	);
	const hydrated = hydrateCuratedManualLayout(
		source,
		curated,
		normalizedLayout,
	);
	const grouping = normalizeGroupingModesForType(
		type,
		normalizeChartGrouping(
			record.grouping,
			hydrated.layout.manual,
			fallback.grouping,
		),
	);
	const layout = canonicalizeManualGrouping(hydrated.layout, type, grouping);
	return {
		id,
		name:
			typeof record.name === 'string' && record.name.trim()
				? record.name.trim()
				: fallback.name,
		type,
		renderer: supportsPlanarRenderer(type)
			? readPlanarRenderer(record.renderer)
			: 'sigma',
		source,
		query: normalizeQuery(record.query, fallback.query, maxNodes),
		curated: hydrated.curated,
		grouping,
		layout,
		display: {
			fadeDistance: readFiniteNumber(
				display.fadeDistance,
				fallback.display.fadeDistance,
			),
			labelSize: readFiniteNumber(
				display.labelSize,
				fallback.display.labelSize,
			),
			scaleLabelsWithZoom: readBoolean(
				display.scaleLabelsWithZoom,
				fallback.display.scaleLabelsWithZoom,
			),
			threeLabelResolution: readThreeLabelResolution(
				display.threeLabelResolution,
				fallback.display.threeLabelResolution,
			),
			labelBold: readBoolean(
				display.labelBold,
				fallback.display.labelBold,
			),
			labelItalic: readBoolean(
				display.labelItalic,
				fallback.display.labelItalic,
			),
			labelPosition: readLabelPosition(
				display.labelPosition,
				fallback.display.labelPosition,
			),
			labelMaxWidth: normalizeLabelMaxWidth(
				display.labelMaxWidth ?? fallback.display.labelMaxWidth,
			),
			labelOffset: readFiniteNumber(
				display.labelOffset,
				fallback.display.labelOffset,
			),
			labelLightTextColor: readColorString(
				display.labelLightTextColor,
				fallback.display.labelLightTextColor,
			),
			labelLightBackgroundColor: readColorString(
				display.labelLightBackgroundColor,
				fallback.display.labelLightBackgroundColor,
			),
			labelLightBackgroundOpacity: clampUnitInterval(
				readFiniteNumber(
					display.labelLightBackgroundOpacity,
					fallback.display.labelLightBackgroundOpacity,
				),
			),
			labelDarkTextColor: readColorString(
				display.labelDarkTextColor,
				fallback.display.labelDarkTextColor,
			),
			labelDarkBackgroundColor: readColorString(
				display.labelDarkBackgroundColor,
				fallback.display.labelDarkBackgroundColor,
			),
			labelDarkBackgroundOpacity: clampUnitInterval(
				readFiniteNumber(
					display.labelDarkBackgroundOpacity,
					fallback.display.labelDarkBackgroundOpacity,
				),
			),
			labelDensity: clampUnitInterval(
				readFiniteNumber(
					display.labelDensity,
					fallback.display.labelDensity,
				),
			),
			mergeReciprocalEdges: display.mergeReciprocalEdges === true,
			parallelEdgeStyle:
				display.parallelEdgeStyle === 'curve' ||
				display.parallelEdgeStyle === 'straight'
					? display.parallelEdgeStyle
					: fallback.display.parallelEdgeStyle,
			cubeFaceOpacity: clampCubeFaceOpacity(
				readFiniteNumber(
					display.cubeFaceOpacity,
					fallback.display.cubeFaceOpacity,
				),
			),
			cubeSize: clampCubeSize(
				readFiniteNumber(display.cubeSize, fallback.display.cubeSize),
			),
			cubeFreeCamera: readBoolean(
				display.cubeFreeCamera,
				fallback.display.cubeFreeCamera,
			),
			timeline: normalizeTimeline(display.timeline),
			nodeBadges: normalizeNodeBadges(display.nodeBadges),
			showMinimap: readBoolean(display.showMinimap, false),
			showTrace: readBoolean(display.showTrace, false),
			overlayLayout: normalizeOverlayLayout(display.overlayLayout),
			showLegend: readBoolean(
				display.showLegend,
				fallback.display.showLegend,
			),
			avoidLabelOverlap: readBoolean(
				display.avoidLabelOverlap,
				fallback.display.avoidLabelOverlap,
			),
			forceLabels: readBoolean(
				display.forceLabels,
				fallback.display.forceLabels,
			),
			enableForceLayout: readBoolean(
				display.enableForceLayout ?? display.enableNodeDragging,
				fallback.display.enableForceLayout,
			),
			showInspector: readBoolean(
				presentation.showInspector,
				readBoolean(display.showInspector, true),
			),
			showFilters: readBoolean(
				presentation.showFilters,
				readBoolean(display.showFilters, true),
			),
		},
		presentation: {
			showInspector: readBoolean(
				presentation.showInspector,
				readBoolean(display.showInspector, true),
			),
			showFilters: readBoolean(
				presentation.showFilters,
				readBoolean(display.showFilters, true),
			),
			dockWidth: readFiniteNumber(presentation.dockWidth, 280),
			curatedPanelWidth: readFiniteNumber(
				presentation.curatedPanelWidth,
				300,
			),
			focusOnSelect: readBoolean(presentation.focusOnSelect, true),
		},
		templateOverrides: normalizeTemplateOverrides(record.templateOverrides),
		style: {
			nodeOverrides: normalizeNodeStyleOverrides(
				styleRecord.nodeOverrides,
				legacyNodeBase,
				globalStyle.defaultNodeStyle,
			),
			unresolvedNodeOverrides: normalizeUnresolvedNodeStyleOverrides(
				styleRecord.unresolvedNodeOverrides,
			),
			linkOverrides: normalizeLinkStyleOverrides(
				styleRecord.linkOverrides,
				legacyLinkBase,
				globalStyle.defaultLinkStyle,
			),
			plainLinkOverrides: normalizePlainLinkStyleOverrides(
				styleRecord.plainLinkOverrides,
			),
			unresolvedLinkOverrides: normalizeUnresolvedLinkStyleOverrides(
				styleRecord.unresolvedLinkOverrides,
			),
			nodeRules: normalizeNodeStyleRules(styleRecord.nodeRules),
			linkRules: normalizeLinkStyleRules(styleRecord.linkRules),
		},
	};
}

function readPlanarRenderer(value: unknown): MetaGraphChart['renderer'] {
	return value === 'g6' ? 'g6' : 'sigma';
}

function normalizeTemplateOverrides(
	value: unknown,
): MetaGraphChart['templateOverrides'] {
	if (!isRecord(value)) {
		return {};
	}
	return Object.fromEntries(
		Object.entries(value).flatMap(([templateId, override]) => {
			const record = isRecord(override) ? override : {};
			return typeof record.defaultGroupId === 'string' &&
				record.defaultGroupId.trim()
				? [
						[
							templateId,
							{ defaultGroupId: record.defaultGroupId.trim() },
						],
					]
				: [];
		}),
	);
}

function canonicalizeManualGrouping(
	layout: MetaGraphChart['layout'],
	type: ViewMode,
	grouping: MetaGraphChart['grouping'],
): MetaGraphChart['layout'] {
	if (!layout.manual) {
		return layout;
	}
	if (type === 'cube') {
		return {
			...layout,
			manual: {
				...layout.manual,
				nodes: Object.fromEntries(
					Object.entries(layout.manual.nodes).map(
						([nodeId, placement]) => [
							nodeId,
							{ x: placement.x, y: placement.y },
						],
					),
				),
				groups: [],
				groupFrames: {},
			},
		};
	}
	const groupFrames = { ...(layout.manual.groupFrames ?? {}) };
	for (const [index, group] of grouping.groups.entries()) {
		groupFrames[group.id] ??= createDefaultGroupFrame(index);
		const frame = groupFrames[group.id];
		if (group.shape === 'circle' && frame) {
			groupFrames[group.id] = normalizeGroupFrameForShape(
				frame,
				'circle',
			);
		}
	}
	return {
		...layout,
		manual: {
			...layout.manual,
			nodes: Object.fromEntries(
				Object.entries(layout.manual.nodes).map(
					([nodeId, placement]) => [
						nodeId,
						{ x: placement.x, y: placement.y },
					],
				),
			),
			groups: [],
			groupFrames,
		},
	};
}

function normalizeGroupingModesForType(
	type: ViewMode,
	grouping: MetaGraphChart['grouping'],
): MetaGraphChart['grouping'] {
	if (type === 'cube') {
		return {
			groups: normalizeCubeGroupDefinitions(grouping.groups),
			overrides: grouping.overrides,
		};
	}
	let changed = false;
	const groups = grouping.groups.map((group) => {
		if (group.mode !== 'system') return group;
		changed = true;
		return { ...group, mode: 'manual' as const };
	});
	return changed ? { ...grouping, groups } : grouping;
}

function createDefaultGroupFrame(index: number) {
	return {
		x: -1.6 + (index % 3) * 3.8,
		y: -1.1 - Math.floor(index / 3) * 2.8,
		width: 3.2,
		height: 2.2,
	};
}

function readThreeLabelResolution(
	value: unknown,
	fallback: ThreeLabelResolution,
): ThreeLabelResolution {
	return value === 'standard' || value === 'high' || value === 'ultra'
		? value
		: fallback;
}

function normalizeChartSource(value: unknown): ChartSource {
	return value === 'curated' ? 'curated' : 'query';
}

function readColorString(value: unknown, fallback: string): string {
	return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function createUniqueChartId(
	baseId: string,
	existingCharts: MetaGraphChart[],
): string {
	const existingIds = new Set(existingCharts.map((chart) => chart.id));
	let id = baseId;
	let index = 2;
	while (existingIds.has(id)) {
		id = `${baseId}-${index}`;
		index += 1;
	}
	return id;
}

function createUniqueChartName(
	baseName: string,
	existingCharts: MetaGraphChart[],
): string {
	const existingNames = new Set(existingCharts.map((chart) => chart.name));
	let name = baseName;
	let index = 2;
	while (existingNames.has(name)) {
		name = `${baseName} ${index}`;
		index += 1;
	}
	return name;
}

export function createChartId(type: ViewMode): string {
	return getDefaultChartId(type);
}

function getDefaultChartId(type: ViewMode): string {
	switch (type) {
		case 'graph':
			return 'knowledge-map';
		case 'graph-3d':
			return 'knowledge-map-3d';
		case 'cube':
			return 'cube-map';
		case 'free':
			return 'free-map';
		case 'flow':
			return 'learning-flow';
		case 'arc':
			return 'arc-diagram';
		case 'hierarchical-edge-bundling':
			return 'hierarchical-edge-bundling';
	}
}

function readViewMode(value: unknown): ViewMode {
	return value === 'flow' ||
		value === 'graph-3d' ||
		value === 'cube' ||
		value === 'free' ||
		value === 'arc' ||
		value === 'hierarchical-edge-bundling'
		? value
		: 'graph';
}
