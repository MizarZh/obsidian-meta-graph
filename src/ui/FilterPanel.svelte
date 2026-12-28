<script lang="ts">
	import type { App } from 'obsidian';
	import type { SettingsPanelMode } from '@/core/types';
	import type {
		WorkspaceSettingsActions,
		WorkspaceSettingsView,
	} from '@/ui/workspace/settings-ports';
	import RelationExpansionPanel from '@/ui/filter-panel/RelationExpansionPanel.svelte';
	import FilterRulesPanel from '@/ui/filter-panel/FilterRulesPanel.svelte';
	import OverlaySettingsPanel from '@/ui/filter-panel/OverlaySettingsPanel.svelte';
	import GraphSettingsPanel from '@/ui/filter-panel/GraphSettingsPanel.svelte';
	import LinkStylePanel from '@/ui/filter-panel/LinkStylePanel.svelte';
	import NodeStylePanel from '@/ui/filter-panel/NodeStylePanel.svelte';
	import TextStylePanel from '@/ui/filter-panel/TextStylePanel.svelte';

	let {
		app,
		panel,
		view,
		actions,
		styleEditorRequest,
	}: {
		app: App;
		panel: SettingsPanelMode;
		view: WorkspaceSettingsView;
		actions: WorkspaceSettingsActions;
		styleEditorRequest?: import('@/ui/workspace/current-style-target').StyleEditorRequest;
	} = $props();
</script>

<aside class="knowledge-workspace-filters" aria-label="View settings">
	{#if panel === 'overlays'}
		<OverlaySettingsPanel view={view.graph} actions={actions.graph} />
	{:else if panel === 'graph'}
		<GraphSettingsPanel
			{app}
			mode={view.graph.mode}
			cubeFaceOpacity={view.graph.cubeFaceOpacity}
			mergeReciprocalEdges={view.graph.mergeReciprocalEdges}
			onMergeReciprocalEdges={actions.graph.setMergeReciprocalEdges}
			parallelEdgeStyle={view.graph.parallelEdgeStyle}
			onParallelEdgeStyle={actions.graph.setParallelEdgeStyle}
			cubeSize={view.graph.cubeSize}
			cubeFreeCamera={view.graph.cubeFreeCamera}
			flowTextNodes={view.graph.flowTextNodes}
			flowBranchFade={view.graph.flowBranchFade}
			onFlowBranchFade={actions.graph.setFlowBranchFade}
			flowSimplifyEdges={view.graph.flowSimplifyEdges}
			onFlowTextNodes={actions.graph.setFlowTextNodes}
			onFlowSimplifyEdges={actions.graph.setFlowSimplifyEdges}
			flowLayout={view.graph.flowLayout}
			onFlowLayout={actions.graph.setFlowLayout}
			networkLayout={view.graph.networkLayout}
			onNetworkLayout={actions.graph.setNetworkLayout}
			stableLayout={view.graph.stableLayout}
			onStableLayout={actions.graph.setStableLayout}
			enableForceLayout={view.graph.enableForceLayout}
			flowEdgeStyle={view.graph.flowEdgeStyle}
			flowDirection={view.graph.flowDirection}
			flowCornerRadius={view.graph.flowCornerRadius}
			flowRelationRules={view.graph.flowRelationRules}
			flowRelationConflictCount={view.graph.flowRelationConflictCount}
			flowRelationFieldSuggestions={view.suggestions.flowRelationFields}
			arcDirection={view.graph.arcDirection}
			nodeSort={view.graph.nodeSort}
			nodeSortDirection={view.graph.nodeSortDirection}
			graphCenterForce={view.graph.graphCenterForce}
			graphRepelForce={view.graph.graphRepelForce}
			graphLinkForce={view.graph.graphLinkForce}
			graphDragLinkForce={view.graph.graphDragLinkForce}
			graphReturnForce={view.graph.graphReturnForce}
			graphLinkDistance={view.graph.graphLinkDistance}
			flowLayerSpacing={view.graph.flowLayerSpacing}
			flowLaneSpacing={view.graph.flowLaneSpacing}
			arcSpacing={view.graph.arcSpacing}
			onFlowEdgeStyle={actions.graph.setFlowEdgeStyle}
			onFlowDirection={actions.graph.setFlowDirection}
			onFlowCornerRadius={actions.graph.setFlowCornerRadius}
			onFlowRelationRules={actions.graph.setFlowRelationRules}
			onArcDirection={actions.graph.setArcDirection}
			onLayoutNodeSort={actions.graph.setLayoutNodeSort}
			onLayoutSortDirection={actions.graph.setLayoutSortDirection}
			onCubeFaceOpacity={actions.graph.setCubeFaceOpacity}
			onCubeSize={actions.graph.setCubeSize}
			onCubeFreeCamera={actions.graph.setCubeFreeCamera}
			onEnableForceLayout={actions.graph.setEnableForceLayout}
			onGraphCenterForce={actions.graph.setGraphCenterForce}
			onGraphRepelForce={actions.graph.setGraphRepelForce}
			onGraphLinkForce={actions.graph.setGraphLinkForce}
			onGraphDragLinkForce={actions.graph.setGraphDragLinkForce}
			onGraphReturnForce={actions.graph.setGraphReturnForce}
			onResetGraphForces={actions.graph.resetGraphForces}
			onGraphLinkDistance={actions.graph.setGraphLinkDistance}
			onFlowLayerSpacing={actions.graph.setFlowLayerSpacing}
			onFlowLaneSpacing={actions.graph.setFlowLaneSpacing}
			onArcSpacing={actions.graph.setArcSpacing}
		/>
	{:else if panel === 'text-style'}
		<TextStylePanel
			fadeDistance={view.labels.fadeDistance}
			labelDensity={view.labels.labelDensity}
			onFadeDistance={actions.labels.setFadeDistance}
			onLabelDensity={actions.labels.setLabelDensity}
			mode={view.labels.mode}
			labelSize={view.labels.labelSize}
			scaleLabelsWithZoom={view.labels.scaleLabelsWithZoom}
			forceLabels={view.labels.forceLabels}
			avoidLabelOverlap={view.labels.avoidLabelOverlap}
			arcLabelAngle={view.labels.arcLabelAngle}
			threeLabelResolution={view.labels.threeLabelResolution}
			labelBold={view.labels.labelBold}
			labelItalic={view.labels.labelItalic}
			labelPosition={view.labels.labelPosition}
			labelOffset={view.labels.labelOffset}
			labelMaxWidth={view.labels.labelMaxWidth}
			onLabelMaxWidth={actions.labels.setLabelMaxWidth}
			labelLightTextColor={view.labels.labelLightTextColor}
			labelLightBackgroundColor={view.labels.labelLightBackgroundColor}
			labelLightBackgroundOpacity={view.labels
				.labelLightBackgroundOpacity}
			labelDarkTextColor={view.labels.labelDarkTextColor}
			labelDarkBackgroundColor={view.labels.labelDarkBackgroundColor}
			labelDarkBackgroundOpacity={view.labels.labelDarkBackgroundOpacity}
			onLabelSize={actions.labels.setLabelSize}
			onScaleLabelsWithZoom={actions.labels.setScaleLabelsWithZoom}
			onForceLabels={actions.labels.setForceLabels}
			onAvoidLabelOverlap={actions.labels.setAvoidLabelOverlap}
			onArcLabelAngle={actions.labels.setArcLabelAngle}
			onThreeLabelResolution={actions.labels.setThreeLabelResolution}
			onLabelBold={actions.labels.setLabelBold}
			onLabelItalic={actions.labels.setLabelItalic}
			onLabelPosition={actions.labels.setLabelPosition}
			onLabelOffset={actions.labels.setLabelOffset}
			onLabelLightTextColor={actions.labels.setLabelLightTextColor}
			onLabelLightBackgroundColor={actions.labels
				.setLabelLightBackgroundColor}
			onLabelLightBackgroundOpacity={actions.labels
				.setLabelLightBackgroundOpacity}
			onLabelDarkTextColor={actions.labels.setLabelDarkTextColor}
			onLabelDarkBackgroundColor={actions.labels
				.setLabelDarkBackgroundColor}
			onLabelDarkBackgroundOpacity={actions.labels
				.setLabelDarkBackgroundOpacity}
		/>
	{:else if panel === 'filters'}
		<FilterRulesPanel
			{app}
			query={view.query.currentQuery}
			globalQuery={view.query.globalQuery}
			folders={view.suggestions.folders}
			tags={view.suggestions.tags}
			metadataFieldSuggestions={view.suggestions.metadataFields}
			metadataFieldTypes={view.suggestions.metadataFieldTypes}
			metadataFieldValueSuggestions={view.suggestions.metadataFieldValues}
			filePathSuggestions={view.suggestions.filePaths}
			onChange={actions.query.updateCurrent}
			onGlobalChange={actions.query.updateGlobal}
		/>
		{#if view.query.canExpand}
			<RelationExpansionPanel
				{app}
				query={view.query.currentQuery}
				fields={view.suggestions.flowRelationFields}
				coreCount={view.query.coreCount}
				contextCount={view.query.contextCount}
				onChange={actions.query.updateCurrent}
			/>
		{/if}
	{:else if panel === 'note-style'}
		<NodeStylePanel
			nodeBadges={view.graph.nodeBadges}
			onNodeBadges={actions.graph.setNodeBadges}
			{styleEditorRequest}
			{app}
			folders={view.suggestions.folders}
			tags={view.suggestions.tags}
			metadataFieldSuggestions={view.suggestions.metadataFields}
			metadataFieldTypes={view.suggestions.metadataFieldTypes}
			metadataFieldValueSuggestions={view.suggestions.metadataFieldValues}
			filePathSuggestions={view.suggestions.filePaths}
			groups={view.suggestions.groups}
			defaultNodeStyle={view.styles.defaultNode}
			globalNodeStyleRules={view.styles.globalNodeRules}
			nodeStyleOverrides={view.styles.nodeOverrides}
			unresolvedNodeStyleOverrides={view.styles.unresolvedNodeOverrides}
			nodeStyleRules={view.styles.nodeRules}
			showUnresolvedLinks={view.query.currentQuery.showUnresolvedLinks}
			onDefaultNodeStyle={actions.styles.setDefaultNode}
			onGlobalNodeStyleRulesChange={actions.styles.setGlobalNodeRules}
			onNodeStyleOverrides={actions.styles.setNodeOverrides}
			onUnresolvedNodeStyleOverrides={actions.styles
				.setUnresolvedNodeOverrides}
			onNodeStyleRulesChange={actions.styles.setNodeRules}
			onMoveNodeStyleRule={actions.styles.moveNodeRule}
		/>
	{:else}
		<LinkStylePanel
			onVisibilityChange={actions.query.updateCurrent}
			{styleEditorRequest}
			{app}
			metadataFieldSuggestions={view.suggestions.metadataFields}
			defaultLinkStyle={view.styles.defaultLink}
			globalLinkStyleRules={view.styles.globalLinkRules}
			linkStyleOverrides={view.styles.linkOverrides}
			plainLinkStyleOverrides={view.styles.plainLinkOverrides}
			unresolvedLinkStyleOverrides={view.styles.unresolvedLinkOverrides}
			linkStyleRules={view.styles.linkRules}
			showPlainLinks={view.query.currentQuery.showPlainLinks}
			showUnresolvedLinks={view.query.currentQuery.showUnresolvedLinks}
			onDefaultLinkStyle={actions.styles.setDefaultLink}
			onGlobalLinkStyleRulesChange={actions.styles.setGlobalLinkRules}
			onLinkStyleOverrides={actions.styles.setLinkOverrides}
			onPlainLinkStyleOverrides={actions.styles.setPlainLinkOverrides}
			onUnresolvedLinkStyleOverrides={actions.styles
				.setUnresolvedLinkOverrides}
			onLinkStyleRulesChange={actions.styles.setLinkRules}
			onMoveLinkStyleRule={actions.styles.moveLinkRule}
		/>
	{/if}
</aside>
