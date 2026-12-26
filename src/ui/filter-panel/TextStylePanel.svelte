<script lang="ts">
	import SettingsSection from '@/ui/settings/SettingsSection.svelte';
	import SettingGrid from '@/ui/settings/SettingGrid.svelte';
	import ColorSetting from '@/ui/settings/fields/ColorSetting.svelte';
	import DropdownSetting from '@/ui/settings/fields/DropdownSetting.svelte';
	import SegmentedSetting from '@/ui/settings/fields/SegmentedSetting.svelte';
	import SliderSetting from '@/ui/settings/fields/SliderSetting.svelte';
	import ToggleSetting from '@/ui/settings/fields/ToggleSetting.svelte';
	import type {
		ArcLabelAngle,
		LabelPosition,
		ThreeLabelResolution,
		ViewMode,
	} from '@/core/types';

	const LABEL_POSITION_OPTIONS: Array<{
		value: LabelPosition;
		label: string;
	}> = [
		{ value: 'auto', label: 'Auto' },
		{ value: 'right', label: 'Right' },
		{ value: 'left', label: 'Left' },
		{ value: 'top', label: 'Top' },
		{ value: 'bottom', label: 'Bottom' },
		{ value: 'center', label: 'Center' },
	];
	const THREE_LABEL_RESOLUTION_OPTIONS = [
		{ value: 'standard', label: 'Standard' },
		{ value: 'high', label: 'High' },
		{ value: 'ultra', label: 'Ultra' },
	] satisfies Array<{ value: ThreeLabelResolution; label: string }>;
	const ARC_LABEL_ANGLE_OPTIONS: Array<{
		value: ArcLabelAngle;
		label: string;
	}> = [
		{ value: 'auto', label: 'Auto' },
		{ value: 0, label: '0°' },
		{ value: 45, label: '45°' },
		{ value: 90, label: '90°' },
	];

	let {
		mode,
		labelSize,
		fadeDistance,
		labelDensity,
		onFadeDistance,
		onLabelDensity,
		labelMaxWidth,
		onLabelMaxWidth,
		scaleLabelsWithZoom,
		forceLabels,
		avoidLabelOverlap,
		arcLabelAngle,
		threeLabelResolution,
		labelBold,
		labelItalic,
		labelPosition,
		labelOffset,
		labelLightTextColor,
		labelLightBackgroundColor,
		labelLightBackgroundOpacity,
		labelDarkTextColor,
		labelDarkBackgroundColor,
		labelDarkBackgroundOpacity,
		onLabelSize,
		onScaleLabelsWithZoom,
		onForceLabels,
		onAvoidLabelOverlap,
		onArcLabelAngle,
		onThreeLabelResolution,
		onLabelBold,
		onLabelItalic,
		onLabelPosition,
		onLabelOffset,
		onLabelLightTextColor,
		onLabelLightBackgroundColor,
		onLabelLightBackgroundOpacity,
		onLabelDarkTextColor,
		onLabelDarkBackgroundColor,
		onLabelDarkBackgroundOpacity,
	}: {
		mode: ViewMode;
		labelSize: number;
		fadeDistance: number;
		labelDensity: number;
		onFadeDistance: (value: number) => void;
		onLabelDensity: (value: number) => void;
		labelMaxWidth: number;
		onLabelMaxWidth: (value: number) => void;
		scaleLabelsWithZoom: boolean;
		forceLabels: boolean;
		avoidLabelOverlap: boolean;
		arcLabelAngle: ArcLabelAngle;
		threeLabelResolution: ThreeLabelResolution;
		labelBold: boolean;
		labelItalic: boolean;
		labelPosition: LabelPosition;
		labelOffset: number;
		labelLightTextColor: string;
		labelLightBackgroundColor: string;
		labelLightBackgroundOpacity: number;
		labelDarkTextColor: string;
		labelDarkBackgroundColor: string;
		labelDarkBackgroundOpacity: number;
		onLabelSize: (value: number) => void;
		onScaleLabelsWithZoom: (value: boolean) => void;
		onForceLabels: (value: boolean) => void;
		onAvoidLabelOverlap: (value: boolean) => void;
		onArcLabelAngle: (value: ArcLabelAngle) => void;
		onThreeLabelResolution: (value: ThreeLabelResolution) => void;
		onLabelBold: (value: boolean) => void;
		onLabelItalic: (value: boolean) => void;
		onLabelPosition: (position: LabelPosition) => void;
		onLabelOffset: (value: number) => void;
		onLabelLightTextColor: (color: string) => void;
		onLabelLightBackgroundColor: (color: string) => void;
		onLabelLightBackgroundOpacity: (value: number) => void;
		onLabelDarkTextColor: (color: string) => void;
		onLabelDarkBackgroundColor: (color: string) => void;
		onLabelDarkBackgroundOpacity: (value: number) => void;
	} = $props();

	let lightProfileOpen = $state(true);
	let darkProfileOpen = $state(true);
</script>

<section class="knowledge-workspace-view-settings">
	<header><h3>Label settings</h3></header>
	<SettingsSection title="Typography">
		<SliderSetting
			label="Max text width"
			tooltip="Limit the label width at 100% zoom. Note names stay unchanged."
			value={labelMaxWidth}
			min={0}
			max={600}
			step={10}
			format={(value) => (value === 0 ? 'Unlimited' : `${value}px`)}
			onChange={onLabelMaxWidth}
			onCommit={onLabelMaxWidth}
		/>
		<SliderSetting
			label="Font size"
			value={labelSize}
			min={4}
			max={28}
			step={0.5}
			format={(value) => value.toFixed(1)}
			onChange={onLabelSize}
			onCommit={onLabelSize}
		/>
		<SettingGrid>
			<ToggleSetting
				label="Bold"
				value={labelBold}
				onChange={onLabelBold}
			/>
			<ToggleSetting
				label="Italic"
				value={labelItalic}
				onChange={onLabelItalic}
			/>
		</SettingGrid>
	</SettingsSection>
	<SettingsSection title="Visibility">
		{#if mode !== 'graph-3d' && mode !== 'cube'}
			<ToggleSetting
				label="Scale text with zoom"
				value={scaleLabelsWithZoom}
				onChange={onScaleLabelsWithZoom}
			/>
			<ToggleSetting
				label="Avoid label overlap"
				description={forceLabels
					? 'Turn off “Always show labels” to use this setting.'
					: 'Move or hide crowded labels.'}
				value={avoidLabelOverlap && !forceLabels}
				disabled={forceLabels}
				onChange={onAvoidLabelOverlap}
			/>
		{/if}
		<ToggleSetting
			label="Always show labels"
			description={mode === 'graph-3d'
				? '3D network always renders every visible label.'
				: ''}
			value={mode === 'graph-3d' ? true : forceLabels}
			disabled={mode === 'graph-3d'}
			onChange={onForceLabels}
		/>
		{#if mode !== 'graph-3d'}
			<SliderSetting
				label="Label density"
				value={labelDensity}
				min={0}
				max={1}
				step={0.05}
				disabled={forceLabels}
				format={(value) => `${Math.round(value * 100)}%`}
				onChange={onLabelDensity}
				commitOnRelease={mode === 'cube'}
			/>
		{/if}
		{#if mode !== 'graph-3d' && mode !== 'cube'}
			<SliderSetting
				label="Fade distance"
				tooltip="Control how far you can zoom out before labels fade."
				value={fadeDistance}
				min={0.25}
				max={4}
				step={0.05}
				format={(value) => String(Number(value.toFixed(2)))}
				onChange={onFadeDistance}
			/>
		{/if}
		{#if mode === 'graph-3d' || mode === 'cube'}
			<DropdownSetting
				label="3D text clarity"
				value={threeLabelResolution}
				options={THREE_LABEL_RESOLUTION_OPTIONS}
				onChange={(value) =>
					onThreeLabelResolution(value as ThreeLabelResolution)}
			/>
		{/if}
	</SettingsSection>
	<SettingsSection title="Position">
		{#if mode !== 'hierarchical-edge-bundling'}
			<DropdownSetting
				label="Text position"
				value={labelPosition}
				options={LABEL_POSITION_OPTIONS}
				onChange={(value) => onLabelPosition(value as LabelPosition)}
			/>
		{/if}
		<SliderSetting
			label="Text offset"
			value={labelOffset}
			min={0}
			max={2.5}
			step={0.1}
			format={(value) => value.toFixed(1)}
			onChange={onLabelOffset}
			onCommit={onLabelOffset}
		/>
		{#if mode === 'arc'}
			<SegmentedSetting
				label="Label angle"
				value={arcLabelAngle}
				options={ARC_LABEL_ANGLE_OPTIONS}
				onChange={(value) => onArcLabelAngle(value as ArcLabelAngle)}
			/>
		{/if}
	</SettingsSection>
	<SettingsSection title="Light profile" bind:open={lightProfileOpen}>
		<SettingGrid density="compact">
			<ColorSetting
				label="Text"
				layout="stacked"
				value={labelLightTextColor}
				commitKey="text:light-text"
				ariaLabel="Light profile text color"
				onChange={onLabelLightTextColor}
			/>
			<ColorSetting
				label="Background"
				layout="stacked"
				value={labelLightBackgroundColor}
				commitKey="text:light-background"
				ariaLabel="Light profile background color"
				onChange={onLabelLightBackgroundColor}
			/>
		</SettingGrid>
		<SliderSetting
			label="Background opacity"
			value={labelLightBackgroundOpacity}
			min={0}
			max={1}
			step={0.05}
			format={(value) => `${Math.round(value * 100)}%`}
			onChange={onLabelLightBackgroundOpacity}
			onCommit={onLabelLightBackgroundOpacity}
		/>
	</SettingsSection>
	<SettingsSection title="Dark profile" bind:open={darkProfileOpen}>
		<SettingGrid density="compact">
			<ColorSetting
				label="Text"
				layout="stacked"
				value={labelDarkTextColor}
				commitKey="text:dark-text"
				ariaLabel="Dark profile text color"
				onChange={onLabelDarkTextColor}
			/>
			<ColorSetting
				label="Background"
				layout="stacked"
				value={labelDarkBackgroundColor}
				commitKey="text:dark-background"
				ariaLabel="Dark profile background color"
				onChange={onLabelDarkBackgroundColor}
			/>
		</SettingGrid>
		<SliderSetting
			label="Background opacity"
			value={labelDarkBackgroundOpacity}
			min={0}
			max={1}
			step={0.05}
			format={(value) => `${Math.round(value * 100)}%`}
			onChange={onLabelDarkBackgroundOpacity}
			onCommit={onLabelDarkBackgroundOpacity}
		/>
	</SettingsSection>
</section>
