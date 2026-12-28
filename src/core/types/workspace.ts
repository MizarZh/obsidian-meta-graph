import type { OverlayLayout } from './overlay';
import type { MetaGraphDock } from '@/core/types/dock';
import type {
	GraphProjection,
	NodeBadgeSettings,
	GraphTraceRequest,
	GraphQuery,
	NodeFilterGroup,
	NodeId,
} from '@/core/types/graph';
import type {
	ChartStyleConfig,
	DefaultLinkStyle,
	DefaultNodeStyle,
	GlobalStyleConfig,
	LinkStyleRule,
	NodeStyleRule,
} from '@/core/types/style';

export type ViewMode =
	| 'graph'
	| 'graph-3d'
	| 'cube'
	| 'free'
	| 'flow'
	| 'arc'
	| 'hierarchical-edge-bundling';
export type ChartSource = 'query' | 'curated';
export type PlanarRendererKind = 'sigma' | 'g6';
export type PlanarViewMode = Exclude<ViewMode, 'graph-3d' | 'cube'>;

export function supportsPlanarRenderer(mode: ViewMode): mode is PlanarViewMode {
	return mode !== 'graph-3d' && mode !== 'cube';
}
export interface CreateChartInput {
	type: ViewMode;
	source: ChartSource;
	name: string;
	renderer?: PlanarRendererKind;
}
export type ThreeLabelResolution = 'standard' | 'high' | 'ultra';
export type SettingsPanelMode =
	| 'graph'
	| 'overlays'
	| 'workspace'
	| 'filters'
	| 'groups'
	| 'text-style'
	| 'note-style'
	| 'link-style';
export type FlowEdgeStyle =
	'straight' | 'curve' | 'spline' | 'orthogonal' | 'bundled';
export type FlowDirection = 'LR' | 'RL' | 'TD' | 'DT';
export type FlowRelationPlacement = 'default' | 'before' | 'after' | 'parallel';
export interface FlowRelationRule {
	id: string;
	field: string;
	placement: FlowRelationPlacement;
}
export type ArcDirection = 'right' | 'left' | 'up' | 'down';
export type ArcLabelAngle = 'auto' | 0 | 45 | 90;
export type LayoutNodeSort =
	| 'name'
	| 'path'
	| 'folder'
	| 'type'
	| 'tag'
	| 'domain'
	| 'created'
	| 'modified'
	| 'degree'
	| 'in-degree'
	| 'out-degree';
export type LayoutSortDirection = 'asc' | 'desc';
export type LabelPosition =
	'auto' | 'right' | 'left' | 'top' | 'bottom' | 'center';
export type NodeOpenMode = 'tab' | 'right-split';
export type ChartType = ViewMode;
export type ConnectionFieldMode =
	'directed' | 'bidirectional' | 'reverse' | 'paired';

export interface ConnectionFieldSpec {
	id: string;
	field: string;
	mode: ConnectionFieldMode;
	reverseField?: string;
}

export type NetworkLayoutKind = 'force-atlas' | 'multilevel-stress';

export type FlowLayoutKind =
	'elk' | 'elk-fast' | 'elk-interactive' | 'stable-layered';

export function normalizeFlowLayoutKind(value: unknown): FlowLayoutKind {
	return value === 'elk-fast' ||
		value === 'elk-interactive' ||
		value === 'stable-layered'
		? value
		: 'elk';
}

export const MAX_FLOW_BRANCH_FADE = 0.9;

export function normalizeFlowBranchFade(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value)
		? Math.min(MAX_FLOW_BRANCH_FADE, Math.max(0, value))
		: 0;
}

export interface ChartLayoutConfig {
	flowLayout?: FlowLayoutKind;
	/** Experimental, Flow only. */
	flowTextNodes?: boolean;
	flowSimplifyEdges?: boolean;
	/** Fraction of opacity removed from cross-branch links in Stable layered. */
	flowBranchFade?: number;
	networkLayout?: NetworkLayoutKind;
	stableLayout?: boolean;
	engine:
		| 'force-atlas'
		| 'force-3d'
		| 'cube-3d'
		| 'free'
		| 'elk'
		| 'arc'
		| 'hierarchical-edge-bundling';
	spacing: number;
	centerForce?: number;
	repelForce?: number;
	linkForce?: number;
	dragLinkForce?: number;
	returnForce?: number;
	linkDistance?: number;
	layerSpacing?: number;
	laneSpacing?: number;
	direction?: FlowDirection;
	flowRelationRules?: FlowRelationRule[];
	arcDirection?: ArcDirection;
	arcLabelAngle?: ArcLabelAngle;
	nodeSort?: LayoutNodeSort;
	nodeSortDirection?: LayoutSortDirection;
	edgeStyle?: FlowEdgeStyle;
	cornerRadius?: number;
	manual?: ManualLayoutConfig;
}

export type ChartGroupMode = 'manual' | 'rule' | 'system';
export type ChartGroupShape = 'auto' | 'circle' | 'rectangle';

export interface ChartGroupDefinition {
	id: string;
	name: string;
	color: string;
	mode: ChartGroupMode;
	shape?: ChartGroupShape;
	padding: number;
	rule?: NodeFilterGroup;
}

export interface ChartGroupingConfig {
	groups: ChartGroupDefinition[];
	overrides: Record<NodeId, string | null>;
}

export interface NodePlacement {
	x: number;
	y: number;
	groupId?: string;
}

export interface GroupFrame {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface ChartGroup extends ChartGroupDefinition, GroupFrame {}

export interface ManualLayoutConfig {
	nodes: Record<NodeId, NodePlacement>;
	/** Cube faces and legacy Free groups. Free geometry uses groupFrames. */
	groups: ChartGroup[];
	groupFrames?: Record<string, GroupFrame>;
}

export interface TimelineConfig {
	enabled: boolean;
	field: 'created' | 'modified';
	start: number | null;
	end: number | null;
	current: number | null;
	nodeCount: number | null;
	step: 'day' | 'week' | 'month' | 'node';
	speed: number;
}

export interface ChartDisplayConfig {
	timeline: TimelineConfig;
	nodeBadges: NodeBadgeSettings;
	showLegend: boolean;
	showMinimap: boolean;
	showTrace: boolean;
	overlayLayout: OverlayLayout;
	mergeReciprocalEdges?: boolean;
	parallelEdgeStyle?: 'straight' | 'curve';
	fadeDistance: number;
	labelSize: number;
	scaleLabelsWithZoom: boolean;
	threeLabelResolution: ThreeLabelResolution;
	labelBold: boolean;
	labelItalic: boolean;
	labelPosition: LabelPosition;
	labelOffset: number;
	labelMaxWidth: number;
	labelLightTextColor: string;
	labelLightBackgroundColor: string;
	labelLightBackgroundOpacity: number;
	labelDarkTextColor: string;
	labelDarkBackgroundColor: string;
	labelDarkBackgroundOpacity: number;
	labelDensity: number;
	cubeFaceOpacity: number;
	cubeSize: number;
	cubeFreeCamera: boolean;
	forceLabels: boolean;
	avoidLabelOverlap: boolean;
	enableForceLayout: boolean;
	showInspector: boolean;
	showFilters: boolean;
}

export interface CuratedWorkspaceFile {
	path: NodeId;
	note?: string;
	hidden?: boolean;
	x?: number;
	y?: number;
	groupId?: string;
}

export interface CuratedWorkspaceContext {
	enabled: boolean;
	depth: number;
	includeOutgoingLinks: boolean;
	includeBacklinks: boolean;
	includeMetadataRelations: boolean;
}

export interface CuratedWorkspaceConfig {
	files: CuratedWorkspaceFile[];
	context: CuratedWorkspaceContext;
}

export interface ChartPresentationConfig {
	showInspector: boolean;
	showFilters: boolean;
	dockWidth: number;
	curatedPanelWidth: number;
	focusOnSelect: boolean;
}

export interface ChartTemplateOverride {
	defaultGroupId: string;
}

export interface MetaGraphChart {
	id: string;
	name: string;
	type: ChartType;
	/** Per-chart renderer preference for planar views. */
	renderer?: PlanarRendererKind;
	source: ChartSource;
	query: GraphQuery;
	curated: CuratedWorkspaceConfig;
	grouping: ChartGroupingConfig;
	layout: ChartLayoutConfig;
	display: ChartDisplayConfig;
	presentation: ChartPresentationConfig;
	templateOverrides: Record<string, ChartTemplateOverride>;
	style: ChartStyleConfig;
}

export interface MetaGraphDocument {
	globalQuery: GraphQuery;
	globalStyle: GlobalStyleConfig;
	charts: MetaGraphChart[];
	activeChart: string;
	connectionFields: string[];
	connectionFieldSpecs: ConnectionFieldSpec[];
	connectionFieldModes: Record<string, ConnectionFieldMode>;
	activeConnectionFieldSpecId: string;
	activeConnectionField: string;
	dock: MetaGraphDock;
}

export interface WorkspaceState {
	mergeReciprocalEdges?: boolean;
	parallelEdgeStyle?: 'straight' | 'curve';
	charts: MetaGraphChart[];
	activeChartId: string;
	mode: ViewMode;
	renderer: PlanarRendererKind;
	chartSource: ChartSource;
	flowEdgeStyle: FlowEdgeStyle;
	flowDirection: FlowDirection;
	flowRelationRules: FlowRelationRule[];
	flowRelationConflictCount: number;
	arcDirection: ArcDirection;
	arcLabelAngle: ArcLabelAngle;
	nodeSort: LayoutNodeSort;
	nodeSortDirection: LayoutSortDirection;
	fadeDistance: number;
	labelSize: number;
	scaleLabelsWithZoom: boolean;
	threeLabelResolution: ThreeLabelResolution;
	labelBold: boolean;
	labelItalic: boolean;
	labelPosition: LabelPosition;
	labelOffset: number;
	labelMaxWidth: number;
	labelLightTextColor: string;
	labelLightBackgroundColor: string;
	labelLightBackgroundOpacity: number;
	labelDarkTextColor: string;
	labelDarkBackgroundColor: string;
	labelDarkBackgroundOpacity: number;
	labelDensity: number;
	cubeFaceOpacity: number;
	cubeSize: number;
	cubeFreeCamera: boolean;
	forceLabels: boolean;
	avoidLabelOverlap: boolean;
	enableForceLayout: boolean;
	nodeBadges: NodeBadgeSettings;
	showLegend: boolean;
	showMinimap: boolean;
	showTrace: boolean;
	overlayLayout: OverlayLayout;
	graphSpacing: number;
	timeline: TimelineConfig;
	graphCenterForce: number;
	graphRepelForce: number;
	graphLinkForce: number;
	graphDragLinkForce: number;
	graphReturnForce: number;
	graphLinkDistance: number;
	flowSpacing: number;
	flowLayerSpacing: number;
	flowLaneSpacing: number;
	flowCornerRadius: number;
	arcSpacing: number;
	grouping: ChartGroupingConfig;
	manualLayout: ManualLayoutConfig;
	layoutRevision: number;
	currentNoteId?: NodeId;
	selectedNodeId?: NodeId;
	selectedEdgeId?: string;
	selectedGroupId?: string;
	hoveredNodeId?: NodeId;
	query: GraphQuery;
	curated: CuratedWorkspaceConfig;
	globalQuery: GraphQuery;
	defaultNodeStyle: Required<DefaultNodeStyle>;
	defaultLinkStyle: Required<DefaultLinkStyle>;
	globalNodeStyleRules: NodeStyleRule[];
	globalLinkStyleRules: LinkStyleRule[];
	connectionFields: string[];
	connectionFieldSpecs: ConnectionFieldSpec[];
	connectionFieldModes: Record<string, ConnectionFieldMode>;
	activeConnectionFieldSpecId: string;
	activeConnectionField: string;
	connectionUndoCount: number;
	connectionRedoCount: number;
	dock: MetaGraphDock;
	projection?: GraphProjection;
	/** Transient view-only tracing; never written to chart settings. */
	trace?: GraphTraceRequest;
	availableFolders: string[];
	availableTags: string[];
	availableDomains: string[];
}
