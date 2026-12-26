export interface GraphPalette {
	node: string;
	selected: string;
	edge: string;
	mutedNode: string;
	mutedEdge: string;
	label: string;
	labelBackground: string;
	background?: string;
	/** Source background for label theme selection when the surface is transparent. */
	labelThemeBackground?: string;
}

export function readGraphPalette(container: HTMLElement): GraphPalette {
	// Insert every probe before the first computed-style read. Alternating
	// DOM writes and style reads here would force a flush for every color.
	const probe = (token: string, fallback: string) => {
		const element = container.createSpan({
			cls: 'knowledge-workspace-color-probe',
			attr: { 'aria-hidden': 'true' },
		});
		element.style.color = `var(${token}, ${fallback})`;
		return { element, fallback };
	};
	const colors = {
		node: probe('--interactive-accent', '#7c6ff0'),
		selected: probe('--color-orange', '#e08b36'),
		edge: probe('--text-muted', '#888888'),
		muted: probe('--background-modifier-border', '#555555'),
		label: probe('--text-normal', '#000'),
		background: probe('--background-primary', '#202020'),
	};
	try {
		const read = ({ element, fallback }: ReturnType<typeof probe>) =>
			getComputedStyle(element).color || fallback;
		const background = read(colors.background);
		const muted = read(colors.muted);
		return {
			node: read(colors.node),
			selected: read(colors.selected),
			edge: read(colors.edge),
			mutedNode: muted,
			mutedEdge: muted,
			label: read(colors.label),
			labelBackground: withAlpha(background, 0.82),
			background,
		};
	} finally {
		for (const { element } of Object.values(colors)) element.remove();
	}
}

export function withAlpha(color: string, alpha: number): string {
	const hex = color.trim().match(/^#([\da-f]{3}|[\da-f]{6})$/iu);
	if (hex) {
		const value = hex[1] ?? '';
		const expanded =
			value.length === 3
				? value
						.split('')
						.map((channel) => `${channel}${channel}`)
						.join('')
				: value;
		const r = Number.parseInt(expanded.slice(0, 2), 16);
		const g = Number.parseInt(expanded.slice(2, 4), 16);
		const b = Number.parseInt(expanded.slice(4, 6), 16);
		return `rgba(${r}, ${g}, ${b}, ${alpha})`;
	}
	const channels = color.match(/[\d.]+/gu);
	if (!channels || channels.length < 3) {
		return `rgba(32, 32, 32, ${alpha})`;
	}
	return `rgba(${channels[0]}, ${channels[1]}, ${channels[2]}, ${alpha})`;
}
