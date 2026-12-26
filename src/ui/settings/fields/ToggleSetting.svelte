<script lang="ts">
	import SettingRow from '@/ui/settings/SettingRow.svelte';
	import ObsidianToggle from '@/ui/obsidian/ObsidianToggle.svelte';
	import type { SettingLayout } from '@/ui/settings/types';

	let {
		label,
		description = '',
		value,
		layout = 'row',
		disabled = false,
		ariaLabel = label,
		class: className = '',
		onChange,
	}: {
		label: string;
		description?: string;
		value: boolean;
		layout?: SettingLayout;
		disabled?: boolean;
		ariaLabel?: string;
		class?: string;
		onChange: (value: boolean) => void;
	} = $props();
</script>

<SettingRow
	{label}
	{description}
	{layout}
	class={`knowledge-workspace-setting-toggle ${className}`.trim()}
>
	<ObsidianToggle {value} {disabled} {ariaLabel} {onChange} />
</SettingRow>
