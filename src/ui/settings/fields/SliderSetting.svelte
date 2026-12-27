<script lang="ts">
	import SettingRow from '@/ui/settings/SettingRow.svelte';
	import ObsidianSlider from '@/ui/obsidian/ObsidianSlider.svelte';
	import type {
		NumericSettingFormatter,
		SettingLayout,
	} from '@/ui/settings/types';

	let {
		label,
		description = '',
		tooltip,
		value,
		min,
		max,
		step,
		layout = 'row',
		format = (nextValue) => String(nextValue),
		disabled = false,
		commitOnRelease = false,
		ariaLabel = tooltip ? `${label}. ${tooltip}` : label,
		class: className = '',
		onChange,
		onCommit,
	}: {
		label: string;
		description?: string;
		tooltip?: string;
		value: number;
		min: number | null;
		max: number | null;
		step: number | 'any';
		layout?: SettingLayout;
		format?: NumericSettingFormatter;
		disabled?: boolean;
		commitOnRelease?: boolean;
		ariaLabel?: string;
		class?: string;
		onChange: (value: number) => void;
		onCommit?: (value: number) => void;
	} = $props();
	// Refreshing the workspace can invalidate the value prop mid-drag.
	// Keep the draft independent until the native change event commits it.
	let draft = $state<number>();
	const preview = $derived(draft ?? value);

	function update(next: number): void {
		if (commitOnRelease) {
			// Returning to the original value need not fire a change event.
			draft = next === value ? undefined : next;
		} else onChange(next);
	}

	function commit(next: number): void {
		if (commitOnRelease) {
			draft = undefined;
			if (next !== value) onChange(next);
		} else onCommit?.(next);
	}
</script>

<SettingRow {label} {description} {tooltip} {layout} class={className}>
	<div class="knowledge-workspace-slider-value">
		<ObsidianSlider
			value={preview}
			{min}
			{max}
			{step}
			{disabled}
			{ariaLabel}
			onChange={update}
			onCommit={commit}
		/>
		<span>{format(preview)}</span>
	</div>
</SettingRow>
