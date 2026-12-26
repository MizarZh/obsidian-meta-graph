<script lang="ts">
	import { ButtonComponent, type IconName } from 'obsidian';
	import { onMount } from 'svelte';

	let {
		text = '',
		icon,
		showLabelWithIcon = false,
		disabled = false,
		active = false,
		cta = false,
		destructive = false,
		tooltip,
		ariaLabel,
		ariaExpanded,
		ariaPressed,
		role,
		class: className = '',
		onClick,
		onPointerDown,
	}: {
		text?: string;
		icon?: IconName;
		showLabelWithIcon?: boolean;
		disabled?: boolean;
		active?: boolean;
		cta?: boolean;
		destructive?: boolean;
		tooltip?: string;
		ariaLabel?: string;
		ariaExpanded?: boolean;
		ariaPressed?: boolean;
		role?: string;
		class?: string;
		onClick?: (event: MouseEvent) => void;
		onPointerDown?: (event: PointerEvent) => void;
	} = $props();

	let containerEl: HTMLSpanElement;
	let button: ButtonComponent | undefined;

	function callOptionalButtonMethod(name: string): void {
		const method = (
			button as unknown as Record<string, unknown> | undefined
		)?.[name];
		if (typeof method === 'function') {
			method.call(button);
		}
	}

	onMount(() => {
		button = new ButtonComponent(containerEl);
		button.onClick((event) => onClick?.(event));
		const handlePointerDown = (event: PointerEvent) =>
			onPointerDown?.(event);
		button.buttonEl.addEventListener('pointerdown', handlePointerDown);

		return () => {
			button?.buttonEl.removeEventListener(
				'pointerdown',
				handlePointerDown,
			);
			containerEl.textContent = '';
			button = undefined;
		};
	});

	$effect(() => {
		if (!button) {
			return;
		}

		if (icon && showLabelWithIcon) {
			// Rebuild the contents so reactive updates never accumulate labels/icons.
			button.buttonEl.replaceChildren();
			button.setIcon(icon);
			if (text) {
				const label =
					button.buttonEl.ownerDocument.createElement('span');
				label.textContent = text;
				button.buttonEl.append(label);
			}
		} else {
			button.setButtonText(text);
			if (icon) button.setIcon(icon);
		}
		button.setDisabled(disabled);
		button.buttonEl.className = className;
		button.buttonEl.classList.toggle(
			'knowledge-workspace-obsidian-icon-button',
			Boolean(icon && !text),
		);
		button.buttonEl.classList.toggle('active', active);
		button.buttonEl.setAttribute('type', 'button');
		if (ariaExpanded === undefined)
			button.buttonEl.removeAttribute('aria-expanded');
		else
			button.buttonEl.setAttribute('aria-expanded', String(ariaExpanded));
		if (ariaPressed === undefined)
			button.buttonEl.removeAttribute('aria-pressed');
		else button.buttonEl.setAttribute('aria-pressed', String(ariaPressed));
		if (ariaLabel) {
			button.buttonEl.setAttribute('aria-label', ariaLabel);
		} else {
			button.buttonEl.removeAttribute('aria-label');
		}
		if (role) {
			button.buttonEl.setAttribute('role', role);
		} else {
			button.buttonEl.removeAttribute('role');
		}
		if (tooltip) {
			button.setTooltip(tooltip);
		}
		if (cta) {
			callOptionalButtonMethod('setCta');
		} else {
			callOptionalButtonMethod('removeCta');
		}
		if (destructive) {
			callOptionalButtonMethod('setDestructive');
		} else {
			callOptionalButtonMethod('removeDestructive');
		}
		button.buttonEl.classList.toggle('mod-cta', cta);
		button.buttonEl.classList.toggle('mod-destructive', destructive);
	});
</script>

<span class="knowledge-workspace-obsidian-control" bind:this={containerEl}
></span>
