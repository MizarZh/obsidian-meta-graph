<script lang="ts">
	import {
		getActiveChart,
		getActiveChartStyle,
	} from '@/workspace/state/chart-selectors';

	import { createWorkspaceContextMenu } from '@/ui/workspace/context-menu';
	import { createWorkspaceExport } from '@/ui/workspace/export-actions';
	import {
		createWorkspaceCommands,
		isEditableTarget,
	} from '@/ui/workspace/commands';
	import { ViewConfigurationModal } from '@/ui/ViewConfigurationModal';
	import {
		CORNER_POSITIONS,
		COLLAPSED_SIDE_WIDTH,
		activeOverlayTab,
		initialSidePanels,
		sidePanelsAt,
	} from '@/workspace/meta-graph/overlay-layout';
	import type {
		CornerPosition,
		CornerPanelId,
		OverlayLayout,
	} from '@/core/types/overlay';
	import type { GraphTraceRequest } from '@/core/types';
	import TraceBar from '@/ui/workspace/TraceBar.svelte';
	import { traceVisibleGraph } from '@/ui/workspace/graph-trace';
	import { Notice, type App } from 'obsidian';
	import { onMount, untrack } from 'svelte';
	import { createCanvasResizeHandler } from '@/ui/workspace/canvas-resize';
	import type { NodeHoverMode } from '@/settings/settings';
	import type {
		ChartSource,
		DebugSnapshot,
		DockConnectionDirection,
		KnowledgeNode,
		NodeOpenMode,
		SettingsPanelMode,
		ViewMode,
		WorkspaceState,
	} from '@/core/types';
	import { supportsPlanarRenderer } from '@/core/types';
	import { getNodeBadgeIds } from '@/ui/workspace/context-badges';
	import ContextBadges from '@/ui/workspace/ContextBadges.svelte';
	import GraphMinimap from '@/ui/workspace/GraphMinimap.svelte';
	import type {
		ConnectionPanelLayout,
		PersistedMetaGraphDocumentV2,
		WorkspaceRightPanelTab,
		WorkspaceSessionState,
	} from '@/workspace/meta-graph-v2/types';
	import { createWorkspaceSessionState } from '@/workspace/workspace-session';
	import { formatError as formatErrorMessage } from '@/core/errors';
	import type { ConnectionDragState } from '@/graph/renderers/renderer-events';
	import type { GraphRenderer } from '@/graph/renderers/renderer-adapter';
	import {
		LayoutSnapshotStore,
		type LayoutSnapshot,
	} from '@/layouts/stable-layout';
	import type { WorkspaceController } from '@/workspace/workspace-controller';
	import DebugPanel from '@/ui/DebugPanel.svelte';
	import type { DockDragPayload } from '@/ui/dock/types';
	import type { DockPayloadGraphAction } from '@/ui/dock/connection';
	import {
		getMetadataFieldSuggestions,
		getMetadataFieldTypes,
		getMetadataFieldValueSuggestions,
	} from '@/ui/filter-config';
	import {
		type GraphConnectionDropTarget,
		type GraphConnectionDropAction,
	} from '@/ui/interactions/graph-connection-drop';
	import {
		WORKSPACE_ACTION_DEFINITIONS,
		type WorkspaceActionId,
	} from '@/ui/interactions/keyboard-shortcuts';
	import {
		getDockNoteEntries,
		getFilePathSuggestions,
		getWorkspaceNodeColor,
		getWorkspaceNodeColors,
	} from '@/ui/workspace/derived';
	import { shouldCloseSettingsPanelForChartSource } from '@/ui/workspace/settings-panel';
	import {
		createWorkspaceSettingsActions,
		createWorkspaceSettingsView,
	} from '@/ui/workspace/settings-ports';
	import {
		readInteractiveAccentColor,
		readThemeSignature,
	} from '@/ui/workspace/theme';
	import { openResolvedMetadataLink } from '@/ui/workspace/metadata-link-actions';
	import {
		openWorkspaceCreateStandaloneTemplateNote,
		openWorkspaceCreateTemplateNote,
	} from '@/ui/workspace/workspace-template-flow';
	import {
		WorkspaceAutoSave,
		isWorkspaceInteractionOnlyChange,
	} from '@/ui/workspace/autosave';
	import { bindWorkspaceRendererEvents } from '@/ui/workspace/renderer-events';
	import {
		moveWorkspaceRuntimeGroupNodes,
		syncWorkspaceRendererGroups,
	} from '@/ui/workspace/renderer-groups';
	import {
		createWorkspaceGroupByNode,
		WorkspaceRendererLifecycle,
	} from '@/ui/workspace/renderer-lifecycle';
	import { WorkspaceRenderCoordinator } from '@/ui/workspace/renderer-coordinator';
	import {
		DockCuratedDropController,
		type DockCuratedDropAction,
		type DockCuratedDropPreview,
	} from '@/ui/workspace/dock-curated-drop';
	import { DockGraphDragController } from '@/ui/workspace/dock-graph-drag';
	import { GraphDockConnectionController } from '@/ui/workspace/graph-dock-connection';
	import WorkspaceSettingsPopover from '@/ui/workspace/WorkspaceSettingsPopover.svelte';
	import { type StyleEditorRequest } from '@/ui/workspace/current-style-target';
	import WorkspaceMainPanels from '@/ui/workspace/WorkspaceMainPanels.svelte';
	import GraphLegend from '@/ui/workspace/GraphLegend.svelte';
	import GraphTimeline from '@/ui/workspace/GraphTimeline.svelte';
	import {
		applyTimeline,
		timelineConfigKey,
		supportsTimeline,
	} from '@/graph/timeline';
	import type { TimelineConfig } from '@/core/types';
	import GraphLoadingOverlay from '@/ui/workspace/GraphLoadingOverlay.svelte';
	import {
		GraphLoadingCoordinator,
		waitForGraphLoadingPaint,
	} from '@/ui/workspace/graph-loading';
	import {
		createCuratedConditionDraft,
		type CuratedConditionDraft,
	} from '@/ui/curated/curated-panel-state';
	import {
		getChartSourceSwitchWarning,
		getChartTypeSwitchWarning,
	} from '@/workspace/state/switch-warnings';

	import { ConfirmDeleteViewModal } from '@/ui/ConfirmDeleteWorkspaceModal';
	import { SwitchModeWarningModal } from '@/ui/SwitchModeWarningModal';
	import ObsidianButton from '@/ui/obsidian/ObsidianButton.svelte';
	import Toolbar from '@/ui/Toolbar.svelte';

	let {
		app,
		controller,
		onAutoSave,
		serializeDocument,
		onSessionStateChange,
		initialSession,
		workspaceFilePath,
		showDebugButton,
		openTemplateNoteInNewTab,
		initialDetailsNoteContentExpanded,
		onDetailsNoteContentExpandedChange,
		onOpenNodeInRightSplit,
		getNodeOpenMode,
		getNodeHoverMode = () => 'local',
		onWorkspaceActionsChange,
		readOnly = false,
		sourceVersion = 2,
	}: {
		app: App;
		controller: WorkspaceController;
		onAutoSave: (document: PersistedMetaGraphDocumentV2) => Promise<void>;
		serializeDocument: (
			state: WorkspaceState,
		) => PersistedMetaGraphDocumentV2;
		onSessionStateChange: (session: WorkspaceSessionState) => void;
		initialSession?: WorkspaceSessionState;
		workspaceFilePath?: string;
		showDebugButton: boolean;
		openTemplateNoteInNewTab: boolean;
		initialDetailsNoteContentExpanded: boolean;
		onDetailsNoteContentExpandedChange: (expanded: boolean) => void;
		onOpenNodeInRightSplit: (nodeId: string) => Promise<void>;
		getNodeOpenMode: () => NodeOpenMode;
		getNodeHoverMode?: () => NodeHoverMode;
		onWorkspaceActionsChange?: (
			host:
				| {
						canExecute(action: WorkspaceActionId): boolean;
						execute(action: WorkspaceActionId): boolean;
				  }
				| undefined,
		) => void;
		readOnly?: boolean;
		sourceVersion?: number;
	} = $props();
	// Controller snapshots are replaced immutably. Deep proxies break the
	// reference checks used by rendering and turn selection into graph scans.
	let traceRequest = $state.raw<GraphTraceRequest | undefined>();
	let tracePicking = $state<'source' | 'target' | undefined>();
	const emptyTrace: GraphTraceRequest = {
		mode: 'downstream',
		source: '',
		allFields: true,
		direction: 'outgoing',
	};
	const initialTimelineState = getInitialState();
	let canonicalState = $state.raw(initialTimelineState);
	let timelinePreview: TimelineConfig | undefined;
	let workspaceState: WorkspaceState = $state.raw(
		applyViewState(initialTimelineState),
	);

	const tracePanelVisible = $derived(
		Boolean(traceRequest) || workspaceState.showTrace,
	);

	let preferredCornerTabs = $state<
		Partial<Record<CornerPosition, CornerPanelId>>
	>({});
	let collapsedCorners = $state<Partial<Record<CornerPosition, boolean>>>({});
	const leftPanels = $derived(
		sidePanelsAt(workspaceState.overlayLayout, 'left'),
	);
	const rightPanels = $derived(
		sidePanelsAt(workspaceState.overlayLayout, 'right'),
	);
	function preferCorner(
		id: CornerPanelId,
		layout = workspaceState.overlayLayout,
	): void {
		const position = layout.positions[id] as CornerPosition;
		preferredCornerTabs[position] = id;
		collapsedCorners[position] = false;
	}
	const cornerPanels = $derived([
		...(tracePanelVisible ? [{ id: 'trace', label: 'Trace' }] : []),
		...(workspaceState.showMinimap &&
		supportsPlanarRenderer(workspaceState.mode)
			? [{ id: 'minimap', label: 'Minimap' }]
			: []),
		...(workspaceState.showLegend
			? [{ id: 'legend', label: 'Legend' }]
			: []),
	]);

	function applyViewState(
		state: WorkspaceState,
		timeline = state.timeline,
	): WorkspaceState {
		return { ...applyTimeline(state, timeline), trace: traceRequest };
	}

	function setTrace(request?: GraphTraceRequest, autoPick = true): void {
		if (request) {
			preferCorner('trace');
		}
		traceRequest = request
			? {
					allFields: true,
					direction:
						request.mode === 'upstream' ? 'incoming' : 'outgoing',
					...request,
				}
			: undefined;
		tracePicking =
			!request || !autoPick
				? undefined
				: !request.source
					? 'source'
					: request.mode === 'path' && !request.target
						? 'target'
						: undefined;
		const previous = workspaceState;
		workspaceState = applyViewState(
			canonicalState,
			timelinePreview ?? canonicalState.timeline,
		);
		renderCoordinator.apply(workspaceState, previous);
	}

	function pickTraceEndpoint(endpoint: 'source' | 'target'): void {
		if (tracePicking === endpoint) {
			tracePicking = undefined;
			return;
		}
		if (!traceRequest) setTrace(emptyTrace, false);
		tracePicking = endpoint;
	}

	function selectGraphNode(nodeId?: string): void {
		if (nodeId && traceRequest && tracePicking) {
			suppressNodeOpenUntil = Date.now() + 500;
			setTrace({ ...traceRequest, [tracePicking]: nodeId }, false);
			return;
		}
		controller.selectNode(nodeId);
	}

	function previewTimeline(chartId: string, value?: TimelineConfig): void {
		if (canonicalState.activeChartId !== chartId) return;
		timelinePreview = value;
		traceRequest = undefined;
		const previous = workspaceState;
		workspaceState = applyViewState(
			canonicalState,
			value ?? canonicalState.timeline,
		);
		renderCoordinator.apply(workspaceState, previous);
	}

	function commitTimeline(chartId: string, value: TimelineConfig): void {
		if (canonicalState.activeChartId !== chartId || readOnly) return;
		timelinePreview = undefined;
		controller.setTimeline(value);
	}
	let hoveredNodeId: string | undefined;
	let workspaceRoot: HTMLDivElement;
	let canvas: HTMLDivElement;
	let findNoteInput: HTMLInputElement | undefined;
	let lastThemeSignature = '';
	let debugOpen = $state(false);
	let settingsPanel = $state<SettingsPanelMode | undefined>(undefined);
	let groupEditorRequest = $state<{ groupId: string } | undefined>();
	let styleEditorRequest = $state<StyleEditorRequest | undefined>();
	let settingsPopoverLeft = $state(0);
	let connectionDrag = $state<ConnectionDragState | undefined>(undefined);
	let graphConnectionTargetNotePath = $state<string | undefined>(undefined);
	let graphConnectionTargetTemplateId = $state<string | undefined>(undefined);
	let graphConnectionTargetCurated = $state(false);
	let curatedSelection = $state<Set<string>>(new Set());
	let curatedConditionDrafts = $state<Record<string, CuratedConditionDraft>>(
		{},
	);
	let dockDrag = $state<DockDragPayload | undefined>(undefined);
	let dockCuratedDropPreview = $state<DockCuratedDropPreview | undefined>(
		undefined,
	);
	let dockConnectionDrag = $state<DockDragPayload | undefined>(undefined);
	let dockTargetNodeId = $state<string | undefined>(undefined);
	const initialShellSession = readInitialShellSession();
	const initialPanels = initialSidePanels(
		getActiveChart(initialTimelineState).display,
		initialShellSession,
	);
	let dockOpen = $state(initialPanels.dockOpen);
	let curatedPanelOpen = $state(initialPanels.curatedPanelOpen);
	let connectionOpen = $state(initialShellSession?.connectionOpen ?? true);
	let connectionLayout = $state<ConnectionPanelLayout>(
		initialShellSession?.connectionLayout ?? 'single',
	);
	let connectionPanelHeight = $state(54);
	let rightPanelTab = $state<WorkspaceRightPanelTab>(
		initialShellSession?.rightPanelTab ?? 'details',
	);
	let graphLoading = $state(false);
	let shortcutHelpOpen = $state(false);
	let zoomLevel = $state(100);
	let graphLoadingTarget = $state<string | undefined>(undefined);
	let suppressNodeOpenUntil = 0;
	let activeNodeDropGroupId: string | undefined;
	const activeChartName = $derived(
		workspaceState.charts.find(
			(chart) => chart.id === workspaceState.activeChartId,
		)?.name ?? 'chart',
	);
	const graphLoadingName = $derived(graphLoadingTarget ?? activeChartName);
	const graphLoadingCoordinator = new GraphLoadingCoordinator({
		waitForPaint: () => waitForGraphLoadingPaint(window),
		onChange: (state) => {
			graphLoading = state.visible;
			graphLoadingTarget = state.label;
		},
	});
	const settingsActions = createWorkspaceSettingsActions(
		untrack(() => controller),
		applyOverlaySettings,
	);

	function applyOverlaySettings(layout: OverlayLayout): void {
		const previous = workspaceState.overlayLayout;
		for (const side of ['left', 'right'] as const) {
			const before = sidePanelsAt(previous, side);
			if (sidePanelsAt(layout, side).some((id) => !before.includes(id))) {
				if (side === 'left') curatedPanelOpen = true;
				else dockOpen = true;
			}
		}
		for (const id of ['minimap', 'legend', 'trace'] as const) {
			const position = layout.positions[id];
			if (
				previous.positions[id] !== position &&
				layout.activeTabs[position] === id
			)
				preferCorner(id, layout);
		}
		controller.setOverlayLayout(layout);
		persistSession();
	}

	const layoutSnapshots = new LayoutSnapshotStore();
	const rendererLifecycle = new WorkspaceRendererLifecycle({
		readState: () => workspaceState,
		readLayoutProjection: () => canonicalState.projection,
		readCanvas: () => canvas,
		readLayoutSnapshot: () => getLayoutSnapshot(),
		readContainerSize: () => readContainerSize(),
		waitForCanvasSize: () => waitForCanvasSize(),
		bindEvents: (targetRenderer) => bindEventsForRenderer(targetRenderer),
		syncRendererGroups: () => syncRendererGroups(),
		setRendererDebugState: (state) =>
			controller.setRendererDebugState(state),
		shouldCaptureRuntimeDebug: () => debugOpen,
		setFlowRelationConflictCount: (count) =>
			controller.setFlowRelationConflictCount(count),
		setRenderPending: (pending) =>
			graphLoadingCoordinator.setRendererPending(pending),
		setZoomLevel: (level) => {
			zoomLevel = level;
		},
		readHoveredNodeId: () => hoveredNodeId,
		isLargeVaultModeActive: () => controller.isLargeVaultModeActive(),
		yieldToMainThread: () => yieldForLargeVault(),
		recordPerformance: (name, durationMs, details) =>
			controller.recordPerformance(name, durationMs, details),
	});
	const renderCoordinator = new WorkspaceRenderCoordinator({
		window,
		rendererLifecycle,
		readCanvas: () => canvas,
		readHoveredNodeId: () => hoveredNodeId,
		syncRendererGroups: () => syncRendererGroups(),
		setRendererError: (error) =>
			controller.setRendererDebugState({
				status: 'error',
				error: formatError(error),
			}),
		recordPerformance: (name, durationMs, details) =>
			controller.recordPerformance(name, durationMs, details),
	});
	const dockGraphDrag = new DockGraphDragController({
		window,
		readCanvas: () => canvas,
		readRenderer: () => rendererLifecycle.renderer,
		readHoveredNodeId: () => hoveredNodeId,
		setDockDrag: (payload) => {
			dockDrag = payload;
		},
		setDockConnectionDrag: (payload) => {
			dockConnectionDrag = payload;
		},
		setConnectionDrag: (state) => {
			connectionDrag = state;
		},
		setDockTarget: (nodeId) => {
			dockTargetNodeId = nodeId;
		},
		onDrop: (action) => handleDockPayloadGraphAction(action),
	});
	const dockCuratedDrop = new DockCuratedDropController({
		window,
		readCanvas: () => canvas,
		readRenderer: () => rendererLifecycle.renderer,
		readChartSource: () => workspaceState.chartSource,
		readElementAtPoint: (clientX, clientY) =>
			readWorkspaceDocument().elementFromPoint(clientX, clientY),
		canStartDrag: (payload) => canStartCuratedDrop(payload),
		setDockDrag: (payload) => {
			dockDrag = payload;
		},
		setPreview: (preview) => {
			dockCuratedDropPreview = preview;
		},
		setActiveNodeDropGroupId: (groupId) => {
			activeNodeDropGroupId = groupId;
		},
		onDrop: (action) => handleDockCuratedDropAction(action),
	});
	const graphDockConnection = new GraphDockConnectionController({
		readConnectionDrag: () => connectionDrag,
		readDockConnectionDrag: () => dockConnectionDrag,
		readDocument: () => readWorkspaceDocument(),
		setTarget: (target: GraphConnectionDropTarget) => {
			graphConnectionTargetNotePath = target.notePath;
			graphConnectionTargetTemplateId = target.templateId;
			graphConnectionTargetCurated = target.curated;
		},
		onDrop: (action) => handleGraphConnectionDropAction(action),
	});

	function handleGraphConnectionDropAction(
		action: GraphConnectionDropAction,
	): void {
		if (action.kind === 'add-curated') {
			controller.addCuratedFile(action.sourceNodeId);
			controller.selectNode(action.sourceNodeId);
			return;
		}
		if (action.kind === 'create-from-template') {
			openCreateFromTemplateId(
				action.templateId,
				action.sourceNodeId,
				undefined,
				'from-graph-to-dock',
			);
			return;
		}
		if (action.kind === 'connect-note') {
			void controller
				.connectNodes(
					action.sourceNodeId,
					action.notePath,
					workspaceState.activeConnectionField,
				)
				.then(() => {
					controller.addCuratedFile(action.notePath);
					controller.selectNode(action.notePath);
				})
				.catch((error: unknown) =>
					controller.setRendererDebugState({
						status: 'error',
						error: formatError(error),
					}),
				);
		}
	}

	function connectVisibleNodes(
		sourceNodeId: string,
		targetNodeId: string,
	): void {
		void controller
			.connectNodes(
				sourceNodeId,
				targetNodeId,
				workspaceState.activeConnectionField,
			)
			.catch((error: unknown) =>
				controller.setRendererDebugState({
					status: 'error',
					error: formatError(error),
				}),
			);
	}

	function setGraphConnectionDrag(
		state: ConnectionDragState | undefined,
	): void {
		connectionDrag = state;
		if (!state) {
			graphDockConnection.resetTarget();
		}
	}

	function getInitialState(): WorkspaceState {
		return controller.snapshot;
	}

	function readInitialShellSession(): WorkspaceSessionState['shell'] {
		return initialSession?.shell;
	}

	async function yieldForLargeVault(): Promise<void> {
		if (!controller.isLargeVaultModeActive()) return;
		await new Promise<void>((resolve) =>
			window.requestAnimationFrame(() => resolve()),
		);
	}

	function persistSession(state: WorkspaceState = workspaceState): void {
		onSessionStateChange(
			createWorkspaceSessionState(state, {
				rightPanelTab,
				dockOpen,
				curatedPanelOpen,
				connectionOpen,
				connectionLayout,
			}),
		);
	}

	function toggleDock(): void {
		dockOpen = !dockOpen;
		persistSession();
	}

	function toggleCuratedPanel(): void {
		curatedPanelOpen = !curatedPanelOpen;
		persistSession();
	}

	function toggleConnection(): void {
		connectionOpen = !connectionOpen;
		persistSession();
	}

	function setConnectionLayout(layout: ConnectionPanelLayout): void {
		connectionLayout = layout;
		persistSession();
	}

	function setRightPanelTab(tab: WorkspaceRightPanelTab): void {
		rightPanelTab = tab;
		persistSession();
	}

	let autoSave: WorkspaceAutoSave<PersistedMetaGraphDocumentV2> | undefined;

	function reportAutoSaveError(error: unknown): void {
		new Notice(`Unable to save workspace: ${formatErrorMessage(error)}`);
	}

	export async function flushAutoSave(): Promise<void> {
		try {
			await autoSave?.flush();
		} catch (error) {
			reportAutoSaveError(error);
			throw error;
		}
	}

	onMount(() => {
		const saver = new WorkspaceAutoSave(
			onAutoSave,
			350,
			window,
			serializeDocument,
			reportAutoSaveError,
		);
		autoSave = saver;
		saver.initialize(controller.snapshot);
		const handleCanvasResize = createCanvasResizeHandler(() =>
			rendererLifecycle.resize(),
		);
		const resizeObserver = new ResizeObserver((entries) => {
			handleCanvasResize(entries[0]?.contentRect);
		});
		resizeObserver.observe(canvas);
		// Snippets and accent changes may leave the light/dark classes intact.
		const cssChange = app.workspace.on('css-change', () =>
			rendererLifecycle.refreshPalette(),
		);
		lastThemeSignature = readThemeSignature(readWorkspaceDocument());
		const themeObserver = new MutationObserver(() => {
			refreshRendererTheme();
		});
		themeObserver.observe(readWorkspaceDocument().body, {
			attributes: true,
			attributeFilter: ['class'],
		});
		themeObserver.observe(readWorkspaceDocument().documentElement, {
			attributes: true,
			attributeFilter: ['class'],
		});
		workspaceRoot.addEventListener('keydown', handleWorkspaceKeydown);
		workspaceRoot.addEventListener(
			'pointerdown',
			focusWorkspaceForShortcuts,
		);
		onWorkspaceActionsChange?.({
			canExecute: canExecuteWorkspaceAction,
			execute: executeWorkspaceAction,
		});
		window.addEventListener(
			'mousemove',
			graphDockConnection.handleMouseMove,
			{
				capture: true,
			},
		);
		window.addEventListener('mouseup', graphDockConnection.handleMouseUp, {
			capture: true,
		});
		window.addEventListener(
			'pointermove',
			graphDockConnection.handlePointerMove,
			{
				capture: true,
			},
		);
		window.addEventListener(
			'pointerup',
			graphDockConnection.handlePointerUp,
			{
				capture: true,
			},
		);

		const unsubscribe = controller.subscribe((nextState) => {
			const previousState = workspaceState;
			const previousCanonical = canonicalState;
			if (nextState.activeChartId !== canonicalState.activeChartId) {
				preferredCornerTabs = {};
				collapsedCorners = {};
			} else if (nextState.showTrace && !canonicalState.showTrace)
				preferCorner('trace', nextState.overlayLayout);
			else if (nextState.showMinimap && !canonicalState.showMinimap)
				preferCorner('minimap', nextState.overlayLayout);
			else if (nextState.showLegend && !canonicalState.showLegend)
				preferCorner('legend', nextState.overlayLayout);
			if (canonicalState.showTrace && !nextState.showTrace)
				traceRequest = undefined;
			if (
				nextState.activeChartId !== canonicalState.activeChartId ||
				nextState.mode !== canonicalState.mode ||
				nextState.projection !== canonicalState.projection
			)
				traceRequest = undefined;
			if (
				nextState.activeChartId !== canonicalState.activeChartId ||
				nextState.mode !== canonicalState.mode ||
				nextState.chartSource !== canonicalState.chartSource ||
				timelineConfigKey(nextState.timeline) !==
					timelineConfigKey(canonicalState.timeline)
			)
				timelinePreview = undefined;
			canonicalState = nextState;
			if (
				nextState.activeChartId !== previousState.activeChartId ||
				nextState.chartSource !== previousState.chartSource
			) {
				curatedSelection = new Set();
			}
			workspaceState = applyViewState(
				nextState,
				timelinePreview ?? nextState.timeline,
			);
			if (
				!isWorkspaceInteractionOnlyChange(nextState, previousCanonical)
			) {
				persistSession(nextState);
				saver.schedule(nextState);
			}
			if (
				shouldCloseSettingsPanelForChartSource(
					settingsPanel,
					nextState.chartSource,
				)
			) {
				settingsPanel = undefined;
			}
			renderCoordinator.apply(workspaceState, previousState);
		});

		return () => {
			graphLoadingCoordinator.dispose();
			renderCoordinator.dispose();
			void saver.flush().catch(reportAutoSaveError);
			unsubscribe();
			resizeObserver.disconnect();
			app.workspace.offref(cssChange);
			themeObserver.disconnect();
			workspaceRoot.removeEventListener(
				'keydown',
				handleWorkspaceKeydown,
			);
			onWorkspaceActionsChange?.(undefined);
			workspaceRoot.removeEventListener(
				'pointerdown',
				focusWorkspaceForShortcuts,
			);
			window.removeEventListener(
				'mousemove',
				graphDockConnection.handleMouseMove,
				{
					capture: true,
				},
			);
			window.removeEventListener(
				'mouseup',
				graphDockConnection.handleMouseUp,
				{
					capture: true,
				},
			);
			window.removeEventListener(
				'pointermove',
				graphDockConnection.handlePointerMove,
				{
					capture: true,
				},
			);
			window.removeEventListener(
				'pointerup',
				graphDockConnection.handlePointerUp,
				{
					capture: true,
				},
			);
			dockGraphDrag.resetConnectionDrag();
			dockCuratedDrop.reset();
			rendererLifecycle.dispose();
		};
	});

	function refreshRendererTheme(): void {
		const themeSignature = readThemeSignature(readWorkspaceDocument());
		if (themeSignature === lastThemeSignature) {
			return;
		}
		lastThemeSignature = themeSignature;
		rendererLifecycle.refreshPalette();
	}

	export function syncHoverMode(): void {
		applyHoverMode(rendererLifecycle.renderer);
	}

	function applyHoverMode(renderer?: GraphRenderer): void {
		if (renderer && 'setHoverMode' in renderer)
			renderer.setHoverMode?.(getNodeHoverMode());
	}

	function bindEventsForRenderer(targetRenderer: GraphRenderer): () => void {
		applyHoverMode(targetRenderer);
		return bindWorkspaceRendererEvents({
			renderer: targetRenderer,
			mode: workspaceState.mode,
			readOnly,
			enableForceLayout: workspaceState.enableForceLayout,
			getLayoutSnapshot,
			getOrCreateForceLayoutSimulation: (renderer) =>
				rendererLifecycle.getOrCreateForceLayoutSimulation(renderer),
			getForceLayoutSimulation: () =>
				rendererLifecycle.getForceLayoutSimulation(),
			getSuppressNodeOpenUntil: () => suppressNodeOpenUntil,
			setSuppressNodeOpenUntil: (value) => {
				suppressNodeOpenUntil = value;
			},
			getActiveNodeDropGroupId: () => activeNodeDropGroupId,
			setActiveNodeDropGroupId: (groupId) => {
				activeNodeDropGroupId = groupId;
			},
			onSelect: selectGraphNode,
			onSelectEdge: (edgeId) => controller.selectEdge(edgeId),
			onSelectGroup: (groupId) => controller.selectGroup(groupId),
			onHover: (nodeId?: string) => {
				hoveredNodeId = nodeId;
				rendererLifecycle.setHovered(nodeId);
			},
			onOpen: (nodeId) => {
				if (Date.now() >= suppressNodeOpenUntil) void openNote(nodeId);
			},
			onContextMenu: showGraphContextMenu,
			onConnectionDrag: setGraphConnectionDrag,
			onConnect: connectVisibleNodes,
			onCommitManualNodePosition: (nodeId, position, groupId) => {
				controller.setManualNodePosition(nodeId, position, groupId);
			},
		});
	}

	async function openNote(nodeId: string): Promise<void> {
		if (getNodeOpenMode() === 'right-split') {
			await onOpenNodeInRightSplit(nodeId);
			return;
		}
		await controller.openNode(nodeId);
	}

	function showSelectionDetails(): void {
		rightPanelTab = 'details';
		const layout = workspaceState.overlayLayout;
		const side = layout.positions.details;
		if (side === 'left') curatedPanelOpen = true;
		else dockOpen = true;
		controller.setOverlayLayout({
			...layout,
			hiddenPanels: layout.hiddenPanels.filter((id) => id !== 'details'),
			activeTabs: { ...layout.activeTabs, [side]: 'details' },
		});
		persistSession();
	}

	function syncRendererGroups(): void {
		const groupByNode = createWorkspaceGroupByNode(workspaceState);
		syncWorkspaceRendererGroups(
			rendererLifecycle.renderer,
			workspaceState.mode,
			workspaceState.manualLayout,
			workspaceState.grouping,
			groupByNode,
			getLayoutSnapshot(),
			workspaceState.enableForceLayout,
			{
				onSelectGroup: (groupId) => controller.selectGroup(groupId),
				onContextMenu: (groupId, event) =>
					showGraphContextMenu({ kind: 'group', groupId }, event),
				onMoveStart: (groupId) => {
					if (workspaceState.mode === 'graph') {
						rendererLifecycle.beginGroupForceDrag(
							[...groupByNode]
								.filter(([, id]) => id === groupId)
								.map(([nodeId]) => nodeId),
						);
					}
				},
				onMovePreview: moveRuntimeGroupNodes,
				onMoveCommit: (groupId, delta) => {
					controller.moveGroup(
						groupId,
						delta,
						readRuntimeGroupPositions(groupId),
					);
				},
				onMoveEnd: () => {
					if (workspaceState.mode === 'graph') {
						rendererLifecycle
							.getForceLayoutSimulation()
							?.releaseGroup();
					}
				},
				onResizeCommit: (groupId, geometry) =>
					controller.resizeGroup(groupId, geometry),
			},
		);
	}

	function moveRuntimeGroupNodes(
		groupId: string,
		delta: { x: number; y: number },
	): void {
		if (
			workspaceState.mode === 'graph' &&
			rendererLifecycle.getForceLayoutSimulation()?.moveGroupDrag(delta)
		)
			return;
		const groupByNode = createWorkspaceGroupByNode(workspaceState);
		moveWorkspaceRuntimeGroupNodes(
			rendererLifecycle.renderer,
			getLayoutSnapshot(),
			[...groupByNode]
				.filter(([, assignedGroupId]) => assignedGroupId === groupId)
				.map(([nodeId]) => nodeId),
			delta,
		);
	}

	function readRuntimeGroupPositions(
		groupId: string,
	): Record<string, { x: number; y: number }> {
		const groupByNode = createWorkspaceGroupByNode(workspaceState);
		const positions = getLayoutSnapshot().positions;
		return Object.fromEntries(
			[...groupByNode].flatMap(([nodeId, assignedGroupId]) => {
				const position = positions.get(nodeId);
				return assignedGroupId === groupId && position
					? [[nodeId, position]]
					: [];
			}),
		);
	}

	const nodeBadgeIds = $derived(
		getNodeBadgeIds(
			workspaceState.projection,
			workspaceState.chartSource === 'query' &&
				Boolean(workspaceState.query.relationExpansion?.enabled) &&
				workspaceState.query.relationExpansion?.showBadges !== false,
			traceRequest,
		),
	);

	const selectedNode = $derived(
		workspaceState.projection?.nodes.find(
			(node) => node.id === workspaceState.selectedNodeId,
		),
	);
	const selectedNodeColor = $derived.by(() => {
		if (!selectedNode) {
			return undefined;
		}
		const defaultColor = readInteractiveAccentColor(
			readWorkspaceDocument(),
		);
		return getWorkspaceNodeColor(
			selectedNode,
			workspaceState,
			defaultColor,
		);
	});
	const searchableNodes = $derived(workspaceState.projection?.nodes ?? []);
	const atNodeLimit = $derived(
		workspaceState.chartSource === 'query' && workspaceState.projection
			? workspaceState.projection.nodes.length >=
					workspaceState.query.maxNodes
			: false,
	);
	const debugSnapshot: DebugSnapshot = $derived(
		controller.getDebugSnapshot(workspaceState),
	);
	const indexedNodes: KnowledgeNode[] = $derived.by(() => {
		void workspaceState.projection;
		return controller.getIndexedNodes();
	});
	const indexedNodeSnapshot = $derived({ index: { nodes: indexedNodes } });
	let nodeColorCacheKey: unknown[] = [];
	let cachedNodeColors = new Map<string, string>();
	const nodeColors = $derived.by(() => {
		const defaultColor = readInteractiveAccentColor(
			readWorkspaceDocument(),
		);
		const cacheKey = [
			indexedNodes,
			defaultColor,
			workspaceState.defaultNodeStyle,
			getActiveChartStyle(workspaceState).nodeOverrides,
			workspaceState.globalNodeStyleRules,
			getActiveChartStyle(workspaceState).nodeRules,
			workspaceState.grouping,
		];
		if (
			cacheKey.length === nodeColorCacheKey.length &&
			cacheKey.every((value, index) => value === nodeColorCacheKey[index])
		) {
			return cachedNodeColors;
		}
		nodeColorCacheKey = cacheKey;
		cachedNodeColors = getWorkspaceNodeColors(
			indexedNodes,
			workspaceState,
			defaultColor,
		);
		return cachedNodeColors;
	});
	const dockNoteEntries = $derived(
		getDockNoteEntries(
			indexedNodeSnapshot,
			workspaceState.dock.notes,
			nodeColors,
		),
	);
	const metadataFieldSuggestions = $derived(
		getMetadataFieldSuggestions(indexedNodes),
	);
	const metadataFieldTypes = $derived(getMetadataFieldTypes(indexedNodes));
	const metadataFieldValueSuggestions = $derived(
		getMetadataFieldValueSuggestions(indexedNodes, metadataFieldTypes),
	);
	const filePathSuggestions = $derived(
		getFilePathSuggestions(indexedNodeSnapshot),
	);
	const settingsView = $derived(
		createWorkspaceSettingsView(workspaceState, {
			metadataFields: metadataFieldSuggestions,
			metadataFieldTypes,
			metadataFieldValues: metadataFieldValueSuggestions,
			filePaths: filePathSuggestions,
		}),
	);
	const curatedConditionDraft = $derived.by(
		() =>
			curatedConditionDrafts[workspaceState.activeChartId] ??
			createCuratedConditionDraft(),
	);

	function toggleDebug(): void {
		debugOpen = !debugOpen;
		if (debugOpen) {
			rendererLifecycle.publishDebugState();
		} else {
			window.requestAnimationFrame(() => rendererLifecycle.resize());
		}
	}

	function openSettingsPanel(
		panel: SettingsPanelMode,
		event?: MouseEvent,
		groupId?: string,
		styleKey?: string,
		sourceLabel?: string,
	): void {
		const toolbarTarget =
			panel === 'groups' || styleKey
				? workspaceRoot?.querySelector<HTMLElement>(
						`.knowledge-workspace-settings-tab-${panel}`,
					)
				: undefined;
		const target = toolbarTarget ?? event?.currentTarget;
		if (target instanceof HTMLElement && workspaceRoot) {
			const targetRect = target.getBoundingClientRect();
			const rootRect = workspaceRoot.getBoundingClientRect();
			settingsPopoverLeft = targetRect.left - rootRect.left;
		}
		groupEditorRequest = groupId ? { groupId } : undefined;
		styleEditorRequest = styleKey
			? { key: styleKey, sourceLabel }
			: undefined;
		settingsPanel =
			groupId || styleKey
				? panel
				: settingsPanel === panel
					? undefined
					: panel;
	}

	async function waitForCanvasSize(): Promise<boolean> {
		for (let attempt = 0; attempt < 20; attempt += 1) {
			const { width, height } = canvas.getBoundingClientRect();
			if (width > 0 && height > 0) {
				return true;
			}
			await nextAnimationFrame();
		}
		return false;
	}

	function nextAnimationFrame(): Promise<void> {
		return new Promise((resolve) =>
			window.requestAnimationFrame(() => resolve()),
		);
	}

	async function switchActiveChart(id: string): Promise<void> {
		const targetChart = workspaceState.charts.find(
			(chart) => chart.id === id,
		);
		if (!targetChart || id === workspaceState.activeChartId) {
			return;
		}
		try {
			await graphLoadingCoordinator.runTransition(targetChart.name, () =>
				controller.setActiveChart(id),
			);
		} catch (error) {
			controller.setRendererDebugState({
				status: 'error',
				error: formatError(error),
			});
		}
	}

	function readContainerSize(): { width: number; height: number } {
		const { width, height } = canvas.getBoundingClientRect();
		return { width, height };
	}

	async function recalculateLayout(): Promise<void> {
		getLayoutSnapshot().flowInteractiveHistory = undefined;
		try {
			await rendererLifecycle.rebuild(true, true);
		} catch (error) {
			controller.setRendererDebugState({
				status: 'error',
				error: formatError(error),
			});
		}
	}

	function getLayoutSnapshot(): LayoutSnapshot {
		return layoutSnapshots.get({
			activeChartId: workspaceState.activeChartId,
			mode: workspaceState.mode,
			arcDirection: workspaceState.arcDirection,
			nodeSort: workspaceState.nodeSort,
			nodeSortDirection: workspaceState.nodeSortDirection,
			flowEdgeStyle: workspaceState.flowEdgeStyle,
			flowDirection: workspaceState.flowDirection,
		});
	}

	function formatError(error: unknown): string {
		return formatErrorMessage(error, { includeStack: true });
	}

	function confirmDeleteActiveChart(): void {
		if (workspaceState.charts.length <= 1) {
			return;
		}
		const activeChart = workspaceState.charts.find(
			(chart) => chart.id === workspaceState.activeChartId,
		);
		if (!activeChart) {
			return;
		}
		new ConfirmDeleteViewModal(app, activeChart.name, () =>
			controller.deleteActiveChart(),
		).open();
	}

	function requestChartTypeChange(type: ViewMode): void {
		const warning = getChartTypeSwitchWarning(workspaceState, type);
		if (!warning) {
			controller.setActiveChartType(type);
			return;
		}
		new SwitchModeWarningModal(
			app,
			warning,
			() => controller.setActiveChartType(type),
			() => controller.duplicateActiveChartAndSetType(type),
		).open();
	}

	function requestChartSourceChange(source: ChartSource): void {
		const warning = getChartSourceSwitchWarning(workspaceState, source);
		if (!warning) {
			controller.setActiveChartSource(source);
			return;
		}
		const copyQueryNotesToCurated =
			workspaceState.chartSource === 'query' && source === 'curated';
		const queryNotePaths = copyQueryNotesToCurated
			? readCurrentQueryNotePaths()
			: [];
		new SwitchModeWarningModal(
			app,
			warning,
			() => controller.setActiveChartSource(source, queryNotePaths),
			() =>
				controller.duplicateActiveChartAndSetSource(
					source,
					queryNotePaths,
				),
			copyQueryNotesToCurated ? 'Copy to Curated' : undefined,
		).open();
	}

	function readCurrentQueryNotePaths(): string[] {
		const paths = new Set<string>();
		for (const node of workspaceState.projection?.nodes ?? []) {
			if (node.kind === 'unresolved') {
				continue;
			}
			const path = node.path.trim();
			if (path) {
				paths.add(path);
			}
		}
		return [...paths];
	}

	function focusNodeFromSearch(nodeId: string): void {
		controller.selectNode(nodeId);
		window.requestAnimationFrame(() => rendererLifecycle.focusNode(nodeId));
	}

	function updateCuratedConditionDraft(draft: CuratedConditionDraft): void {
		curatedConditionDrafts = {
			...curatedConditionDrafts,
			[workspaceState.activeChartId]: draft,
		};
	}

	function handleDockPayloadGraphAction(
		action: DockPayloadGraphAction,
	): void {
		if (action.kind === 'create-from-template') {
			void openCreateFromTemplateId(
				action.payload.templateId,
				action.targetNodeId,
				action.payload.label,
				action.direction,
			);
			return;
		}
		if (action.kind === 'none') {
			return;
		}
		void controller
			.connectDockNote(
				action.notePath,
				action.targetNodeId,
				action.direction,
				action.relationField,
			)
			.then(() => {
				controller.addCuratedFile(action.notePath);
				controller.selectNode(action.notePath);
			})
			.catch((error: unknown) =>
				controller.setRendererDebugState({
					status: 'error',
					error: formatError(error),
				}),
			);
	}

	function handleDockCuratedDropAction(action: DockCuratedDropAction): void {
		if (action.kind === 'add-note') {
			controller.addCuratedFile(action.notePath, action.groupId);
			controller.setManualNodePosition(
				action.notePath,
				action.position,
				action.groupId,
			);
			controller.selectNode(action.notePath);
			return;
		}
		void openWorkspaceCreateStandaloneTemplateNote({
			app,
			controller,
			workspaceState,
			openTemplateNoteInNewTab,
			templateId: action.templateId,
			label: action.label,
			position: action.position,
			groupId: action.groupId,
			addToCurated: true,
			openNote,
		}).catch((error: unknown) =>
			controller.setRendererDebugState({
				status: 'error',
				error: formatError(error),
			}),
		);
	}

	function createStandaloneTemplateNote(
		templateId: string,
		label: string,
	): void {
		void openWorkspaceCreateStandaloneTemplateNote({
			app,
			controller,
			workspaceState,
			openTemplateNoteInNewTab,
			templateId,
			label,
			addToCurated: workspaceState.chartSource === 'curated',
			openNote,
		}).catch((error: unknown) =>
			controller.setRendererDebugState({
				status: 'error',
				error: formatError(error),
			}),
		);
	}

	function canStartCuratedDrop(payload: DockDragPayload): boolean {
		if (payload.kind === 'note') {
			return !workspaceState.projection?.nodes.some(
				(node) => node.id === payload.notePath,
			);
		}
		return payload.kind === 'template';
	}

	async function openCreateFromTemplateId(
		templateId: string,
		targetNodeId: string,
		label?: string,
		direction: DockConnectionDirection = 'from-dock-to-graph',
	): Promise<void> {
		await openWorkspaceCreateTemplateNote({
			app,
			controller,
			workspaceState,
			debugSnapshot,
			openTemplateNoteInNewTab,
			templateId,
			targetNodeId,
			label,
			direction,
			openNote,
		});
	}

	function readWorkspaceDocument(): Document {
		return canvas?.ownerDocument ?? document;
	}

	async function openMetadataLink(
		linkText: string,
		sourcePath: string,
	): Promise<void> {
		await openResolvedMetadataLink(linkText, sourcePath, {
			resolveLink: (resolvedLinkText, resolvedSourcePath) =>
				app.metadataCache.getFirstLinkpathDest(
					resolvedLinkText,
					resolvedSourcePath,
				),
			openFile: (file) => openNote(file.path),
		});
	}

	function isGraphOverlayTarget(target: EventTarget | null): boolean {
		if (!(target instanceof HTMLElement)) {
			return false;
		}
		return Boolean(
			target.closest(
				'.knowledge-workspace-dock-panel, .knowledge-workspace-inspector, .knowledge-workspace-connection-panel',
			),
		);
	}

	function handleWorkspaceKeydown(event: KeyboardEvent): void {
		// Escape also works on tab buttons and sliders, which are normally
		// excluded from graph shortcuts. Nested editors can consume it first.
		if (
			settingsPanel &&
			event.key === 'Escape' &&
			!event.defaultPrevented &&
			!event.isComposing &&
			event.target instanceof Element &&
			!event.target.closest(
				'.knowledge-workspace-style-editor, [role="listbox"], input[type="color"]',
			)
		) {
			event.preventDefault();
			event.stopPropagation();
			const opener = workspaceRoot?.querySelector<HTMLButtonElement>(
				`.knowledge-workspace-settings-tab-${settingsPanel}`,
			);
			settingsPanel = undefined;
			opener?.focus({ preventScroll: true });
			return;
		}
		handleWorkspaceCommand(event);
	}

	function focusWorkspaceForShortcuts(event: PointerEvent): void {
		if (
			settingsPanel &&
			event.target instanceof Element &&
			event.target.closest('.knowledge-workspace-toolbar') &&
			!event.target.closest('.knowledge-workspace-settings-tabs')
		) {
			settingsPanel = undefined;
		}
		if (isEditableTarget(event.target)) {
			return;
		}
		// Focusable rows/buttons receive browser focus themselves. Keyboard
		// events already bubble to the workspace; do not blur and refocus them.
		const focusTarget =
			event.target instanceof Element
				? event.target.closest('button, a[href], [tabindex]')
				: null;
		if (focusTarget && focusTarget !== workspaceRoot) return;
		if (workspaceRoot?.ownerDocument.activeElement === workspaceRoot)
			return;
		workspaceRoot?.focus({ preventScroll: true });
	}

	const showGraphContextMenu = createWorkspaceContextMenu({
		get app() {
			return app;
		},
		get state() {
			return workspaceState;
		},
		get readOnly() {
			return readOnly;
		},
		get trace() {
			return traceRequest;
		},
		get controller() {
			return controller;
		},
		viewport: rendererLifecycle,
		recalculateLayout,
		openNote,
		openInSplit: (nodeId) => onOpenNodeInRightSplit(nodeId),
		showDetails: showSelectionDetails,
		openSettingsPanel,
		setTrace,
	});
	const openExport = createWorkspaceExport({
		get app() {
			return app;
		},
		get state() {
			return workspaceState;
		},
		get canvas() {
			return canvas;
		},
		get loading() {
			return graphLoading;
		},
		get metadataFields() {
			return metadataFieldSuggestions;
		},
		get metadataTypes() {
			return metadataFieldTypes;
		},
		lifecycle: rendererLifecycle,
		getLayoutSnapshot,
	});
	const {
		canExecute: canExecuteWorkspaceAction,
		execute: executeWorkspaceAction,
		handleKeydown: handleWorkspaceCommand,
		undo: undoLastConnection,
		redo: redoLastConnection,
	} = createWorkspaceCommands({
		get state() {
			return workspaceState;
		},
		get readOnly() {
			return readOnly;
		},
		get findNoteInput() {
			return findNoteInput;
		},
		get hoveredNodeId() {
			return hoveredNodeId;
		},
		get controller() {
			return controller;
		},
		viewport: rendererLifecycle,
		recalculateLayout,
		openNote,
		switchActiveChart,
		panels: {
			toggleDock,
			toggleCuratedPanel,
			toggleConnection,
			toggleShortcutHelp: () => {
				shortcutHelpOpen = !shortcutHelpOpen;
			},
			dismissContext: () => {
				if (tracePicking) tracePicking = undefined;
				else if (traceRequest) setTrace(undefined);
				else if (shortcutHelpOpen) shortcutHelpOpen = false;
				else if (settingsPanel) settingsPanel = undefined;
				else if (curatedSelection.size > 0)
					curatedSelection = new Set();
				else {
					rendererLifecycle.clearPinnedHover();
					controller.selectNode(undefined);
				}
			},
		},
	});
</script>

<div class="knowledge-workspace" bind:this={workspaceRoot} tabindex="-1">
	<Toolbar
		{app}
		mode={workspaceState.mode}
		chartSource={workspaceState.chartSource}
		enableForceLayout={workspaceState.enableForceLayout}
		onForceLayout={settingsActions.graph.setEnableForceLayout}
		flowDirection={workspaceState.flowDirection}
		onFlowDirection={settingsActions.graph.setFlowDirection}
		charts={workspaceState.charts}
		activeChartId={workspaceState.activeChartId}
		searchNodes={searchableNodes}
		{readOnly}
		onSelectChart={switchActiveChart}
		onCreateChart={(input) => controller.addChart(input)}
		onDuplicateChart={() => controller.duplicateActiveChart()}
		onApplyConfiguration={() => {
			const targetId = workspaceState.activeChartId;
			new ViewConfigurationModal(
				app,
				workspaceState,
				(config, selection) =>
					controller.applyViewConfiguration(
						config,
						selection,
						targetId,
					),
			).open();
		}}
		onRenameChart={(name) => controller.setActiveChartName(name)}
		onChartType={requestChartTypeChange}
		onChartSource={requestChartSourceChange}
		onDeleteChart={confirmDeleteActiveChart}
		onFocusNode={focusNodeFromSearch}
		onFindNoteInputEl={(element) => (findNoteInput = element)}
		onZoomIn={() => rendererLifecycle.zoomIn()}
		onZoomOut={() => rendererLifecycle.zoomOut()}
		{zoomLevel}
		onZoomLevel={(level) => rendererLifecycle.setZoomLevel(level)}
		connectionUndoCount={workspaceState.connectionUndoCount}
		connectionRedoCount={workspaceState.connectionRedoCount}
		onUndoConnection={undoLastConnection}
		onRedoConnection={redoLastConnection}
		onFit={() => rendererLifecycle.fit()}
		onExport={openExport}
		onRefresh={() => controller.refresh(false)}
		onRelayout={recalculateLayout}
		{settingsPanel}
		onSettingsPanel={openSettingsPanel}
		{showDebugButton}
		{debugOpen}
		onToggleDebug={toggleDebug}
		shortcutsOpen={shortcutHelpOpen}
		onShowShortcuts={() => (shortcutHelpOpen = !shortcutHelpOpen)}
	/>
	<div
		class="knowledge-workspace-body"
		class:knowledge-workspace-hidden={debugOpen}
	>
		{#if settingsPanel}
			{#key workspaceState.activeChartId + ':' + settingsPanel}
				<WorkspaceSettingsPopover
					{app}
					view={settingsView}
					actions={settingsActions}
					{readOnly}
					{settingsPanel}
					{settingsPopoverLeft}
					{groupEditorRequest}
					{styleEditorRequest}
					onClose={() => {
						settingsPanel = undefined;
					}}
				/>
			{/key}
		{/if}
		<main
			class="knowledge-workspace-main curated-panel-visible"
			aria-busy={graphLoading}
			class:dock-node-dragging={Boolean(dockDrag)}
			class:minimap-visible={workspaceState.showMinimap &&
				supportsPlanarRenderer(workspaceState.mode)}
			class:connection-collapsed={!connectionOpen}
			class:timeline-top={workspaceState.overlayLayout.positions
				.timeline === 'top'}
			class:trace-visible={tracePanelVisible && !graphLoading}
			class:trace-picking={Boolean(traceRequest && tracePicking) &&
				!graphLoading}
			class:timeline-visible={workspaceState.timeline.enabled &&
				supportsTimeline(workspaceState.mode)}
			style="--overlay-side-count: {Math.max(
				1,
				Number(Boolean(leftPanels.length && curatedPanelOpen)) +
					Number(Boolean(rightPanels.length && dockOpen)),
			)}; --canvas-left: {leftPanels.length && curatedPanelOpen
				? 'var(--curated-panel-width)'
				: '0px'}; --canvas-right: {rightPanels.length && dockOpen
				? 'var(--dock-panel-width)'
				: '0px'}; --dock-panel-width: {rightPanels.length
				? dockOpen
					? `calc(min(${workspaceState.dock.dockWidth}px, var(--side-limit)) + var(--size-4-3))`
					: `calc(${COLLAPSED_SIDE_WIDTH}px + var(--size-4-3))`
				: '0px'}; --curated-panel-width: {leftPanels.length
				? curatedPanelOpen
					? `calc(min(${workspaceState.dock.curatedPanelWidth}px, var(--side-limit)) + var(--size-4-3))`
					: `calc(${COLLAPSED_SIDE_WIDTH}px + var(--size-4-3))`
				: '0px'}; --connection-panel-height: {connectionOpen
				? `${connectionPanelHeight}px`
				: '0px'}"
		>
			<div class="knowledge-workspace-canvas" bind:this={canvas}></div>
			{#if traceRequest && tracePicking && !graphLoading}
				<div class="knowledge-workspace-trace-picking-banner">
					<div class="knowledge-workspace-trace-picking-prompt">
						<span role="status"
							>Selecting {tracePicking === 'source'
								? 'start A'
								: 'end B'} · Click a node</span
						>
						<ObsidianButton
							text="Cancel"
							icon="x"
							ariaLabel="Cancel picking"
							tooltip="Cancel picking (Esc)"
							onClick={() => (tracePicking = undefined)}
						/>
					</div>
				</div>
			{/if}
			{#each CORNER_POSITIONS as position}
				{@const panels = cornerPanels.filter(
					(panel) =>
						workspaceState.overlayLayout.positions[
							panel.id as CornerPanelId
						] === position,
				)}
				{@const preferred = preferredCornerTabs[position]}
				{@const activeCornerPanel =
					panels.find((panel) => panel.id === preferred)?.id ??
					activeOverlayTab(
						workspaceState.overlayLayout,
						position,
						panels.map((panel) => panel.id as CornerPanelId),
					)}
				{@const cornerCollapsed = collapsedCorners[position] ?? false}
				{@const top = position.startsWith('top')}
				{#if panels.length && !graphLoading}
					<aside
						class="knowledge-workspace-corner-panels"
						data-position={position}
						style:--corner-rows={cornerPanels.some((panel) => {
							const other =
								workspaceState.overlayLayout.positions[
									panel.id as CornerPanelId
								];
							return (
								other !== position &&
								other.endsWith(
									position.endsWith('left')
										? 'left'
										: 'right',
								)
							);
						})
							? 2
							: 1}
						class:trace-active={activeCornerPanel === 'trace'}
						aria-label="Graph overlays"
					>
						{#if !cornerCollapsed}
							{#if activeCornerPanel === 'trace'}
								<TraceBar
									{app}
									picking={tracePicking}
									onPick={pickTraceEndpoint}
									request={traceRequest ?? emptyTrace}
									projection={workspaceState.projection}
									result={traceRequest &&
									rendererLifecycle.renderer &&
									workspaceState.projection
										? traceVisibleGraph(
												rendererLifecycle.renderer
													.runtimeGraph,
												workspaceState.projection,
												traceRequest,
											)
										: undefined}
									onChange={(request) =>
										setTrace(request, false)}
								/>
							{/if}
							{#if activeCornerPanel === 'minimap'}
								<GraphMinimap
									embedded
									readRenderer={() =>
										rendererLifecycle.renderer}
									readCanvas={() => canvas}
								/>
							{/if}
							{#if activeCornerPanel === 'legend'}
								<GraphLegend
									embedded
									state={workspaceState}
									metadataFields={metadataFieldSuggestions}
									metadataTypes={metadataFieldTypes}
								/>
							{/if}
						{/if}
						<div class="knowledge-workspace-corner-heading">
							<ObsidianButton
								showLabelWithIcon
								text={panels.find(
									(panel) => panel.id === activeCornerPanel,
								)?.label ?? ''}
								icon={cornerCollapsed !== top
									? 'chevron-up'
									: 'chevron-down'}
								ariaLabel={`${cornerCollapsed ? 'Expand' : 'Collapse'} ${activeCornerPanel}`}
								ariaExpanded={!cornerCollapsed}
								onClick={() => {
									collapsedCorners[position] =
										!cornerCollapsed;
									tracePicking = undefined;
								}}
							/>
						</div>
						{#if panels.length > 1}
							<div
								class="knowledge-workspace-corner-tabs knowledge-workspace-segmented knowledge-workspace-setting-segmented"
								role="group"
								aria-label="Choose overlay"
							>
								{#each panels as panel (panel.id)}
									<ObsidianButton
										text={panel.label +
											(panel.id === 'trace' &&
											traceRequest?.source
												? ' ·'
												: '')}
										active={activeCornerPanel === panel.id}
										ariaPressed={activeCornerPanel ===
											panel.id}
										tooltip={activeCornerPanel === panel.id
											? `${cornerCollapsed ? 'Expand' : 'Collapse'} ${panel.label}`
											: panel.label}
										onClick={() => {
											if (
												activeCornerPanel === panel.id
											) {
												collapsedCorners[position] =
													!cornerCollapsed;
												tracePicking = undefined;
												return;
											}
											preferCorner(
												panel.id as CornerPanelId,
											);
											if (!readOnly)
												controller.setOverlayLayout({
													...workspaceState.overlayLayout,
													activeTabs: {
														...workspaceState
															.overlayLayout
															.activeTabs,
														[position]:
															panel.id as CornerPanelId,
													},
												});
											tracePicking = undefined;
										}}
									/>
								{/each}
							</div>
						{/if}
					</aside>
				{/if}
			{/each}

			{#if !graphLoading && nodeBadgeIds.size}
				<ContextBadges
					settings={workspaceState.nodeBadges}
					readRenderer={() => rendererLifecycle.renderer}
					ids={nodeBadgeIds}
					trace={traceRequest}
				/>
			{/if}

			{#if workspaceState.timeline.enabled && supportsTimeline(workspaceState.mode)}
				{#key `${workspaceState.activeChartId}:${workspaceState.mode}:${workspaceState.chartSource}`}
					{@const chartId = workspaceState.activeChartId}
					<GraphTimeline
						config={workspaceState.timeline}
						baseHiddenNodeIds={canonicalState.projection
							?.hiddenNodeIds}
						nodes={workspaceState.projection?.nodes ?? []}
						{readOnly}
						onPreview={(value) => previewTimeline(chartId, value)}
						onCommit={(value) => commitTimeline(chartId, value)}
					/>
				{/key}
			{/if}

			<GraphLoadingOverlay
				visible={graphLoading}
				label={graphLoadingName}
			/>
			<div class="knowledge-workspace-obsidian-control" inert={readOnly}>
				<WorkspaceMainPanels
					{app}
					{controller}
					{workspaceState}
					{indexedNodes}
					{workspaceFilePath}
					{nodeColors}
					{dockNoteEntries}
					{selectedNode}
					{selectedNodeColor}
					{readOnly}
					{atNodeLimit}
					{metadataFieldSuggestions}
					{connectionDrag}
					{graphConnectionTargetNotePath}
					{graphConnectionTargetTemplateId}
					{graphConnectionTargetCurated}
					{curatedSelection}
					{curatedConditionDraft}
					{dockDrag}
					{dockCuratedDropPreview}
					{dockConnectionDrag}
					{dockTargetNodeId}
					{dockOpen}
					{curatedPanelOpen}
					{connectionOpen}
					{connectionLayout}
					{rightPanelTab}
					{initialDetailsNoteContentExpanded}
					{onDetailsNoteContentExpandedChange}
					onToggleDock={toggleDock}
					onToggleCuratedPanel={toggleCuratedPanel}
					onToggleConnection={toggleConnection}
					onConnectionLayoutChange={setConnectionLayout}
					onConnectionPanelHeightChange={(height) => {
						connectionPanelHeight = Math.max(54, Math.ceil(height));
					}}
					onRightPanelTabChange={setRightPanelTab}
					onLinkPointerDown={dockGraphDrag.handlePointerDown}
					onCuratedPointerDown={dockCuratedDrop.handlePointerDown}
					onCreateTemplateNote={createStandaloneTemplateNote}
					onFocusNode={(nodeId) =>
						rendererLifecycle.focusNode(nodeId)}
					onOpenNote={(nodeId) => void openNote(nodeId)}
					onOpenMetadataLink={(linkText, sourcePath) =>
						void openMetadataLink(linkText, sourcePath)}
					onEditGroup={(event) =>
						openSettingsPanel(
							'groups',
							event,
							workspaceState.selectedGroupId,
						)}
					onCuratedSelectionChange={(paths) => {
						curatedSelection = paths;
					}}
					onCuratedConditionDraftChange={updateCuratedConditionDraft}
					{formatError}
				/>
			</div>
		</main>
		{#if shortcutHelpOpen}
			<aside
				class="knowledge-workspace-shortcut-panel"
				aria-label="Keyboard shortcuts"
			>
				<header>
					<h3>Keyboard shortcuts</h3>
					<ObsidianButton
						icon="x"
						ariaLabel="Close keyboard shortcuts"
						tooltip="Close"
						onClick={() => (shortcutHelpOpen = false)}
					/>
				</header>
				<div class="knowledge-workspace-shortcut-list">
					{#each ['Navigation', 'Selection', 'History'] as group}
						<section>
							<h4>{group}</h4>
							<div class="knowledge-workspace-shortcut-group">
								{#each WORKSPACE_ACTION_DEFINITIONS.filter((action) => action.shortcut && action.group === group) as action}
									<div
										class="knowledge-workspace-shortcut-row"
									>
										<span>{action.label}</span>
										<div
											class="knowledge-workspace-shortcut-keys"
										>
											{#each action.shortcut
												?.replaceAll('Mod', navigator.platform.includes('Mac') ? 'Cmd' : 'Ctrl')
												.split(' / ') ?? [] as shortcut, index}
												{#if index > 0}<span>or</span
													>{/if}
												<kbd>{shortcut}</kbd>
											{/each}
										</div>
									</div>
								{/each}
							</div>
						</section>
					{/each}
				</div>
			</aside>
		{/if}
	</div>
	{#if debugOpen}
		<DebugPanel
			snapshot={debugSnapshot}
			onRefresh={() => controller.refresh(false)}
		/>
	{/if}
	{#if readOnly}
		<div class="knowledge-workspace-notice" role="status">
			Meta Graph v{sourceVersion} is newer than supported v2. Opened read-only.
		</div>
	{/if}
</div>
