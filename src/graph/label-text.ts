/** Zero means unlimited. Truncate only for display; keep full model names. */
export function normalizeLabelMaxWidth(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value)
		? Math.max(0, Math.floor(value))
		: 0;
}

export function truncateLabel(
	text: string,
	maxWidth: number,
	measure: (text: string) => number,
): string {
	if (
		!Number.isFinite(maxWidth) ||
		maxWidth <= 0 ||
		measure(text) <= maxWidth
	)
		return text;
	const suffix = '...';
	if (measure(suffix) > maxWidth) return '';
	const characters = Array.from(text);
	let low = 0;
	let high = characters.length;
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (measure(characters.slice(0, middle).join('') + suffix) <= maxWidth)
			low = middle;
		else high = middle - 1;
	}
	return characters.slice(0, low).join('') + suffix;
}

/** Prefer a balanced phrase break; nine em triggers wrapping, never truncation. */
export function wrapFlowLabel(
	text: string,
	measure: (text: string) => number,
	fontSize: number,
): string[] {
	const width = measure(text);
	if (!(fontSize > 0) || width <= 9 * fontSize) return [text];
	const chars = Array.from(text);
	let best = Infinity;
	let split = 0;
	// Score likely boundaries using character widths, then measure the final
	// lines in the renderer. Avoid measuring every possible substring.
	const widths = chars.map((char) => measure(char));
	const total = widths.reduce((sum, value) => sum + value, 0);
	let prefix = 0;
	for (let i = 1; i < chars.length; i++) {
		const before = chars[i - 1]!;
		const after = chars[i]!;
		prefix += widths[i - 1]!;
		if (
			/[（【《「“(\[\u200d]/u.test(before) ||
			/[，。；：？！、）】》」”.,;:!?)\]\u200d\p{Mark}]/u.test(after)
		)
			continue;
		const balance = Math.abs(prefix - total / 2) / fontSize;
		const penalty =
			/[\s，。；：、,:;—]/u.test(before) || /[（【《「“(]/u.test(after)
				? 0
				: /[与和及或]/u.test(after) || /[的]/u.test(before)
					? 0.35
					: /[a-z0-9]/i.test(before) && /[a-z0-9]/i.test(after)
						? 4
						: 1.6;
		const score = balance + penalty;
		if (score < best) {
			best = score;
			split = i;
		}
	}
	if (!split) return [text];
	const lines = [
		chars.slice(0, split).join('').trimEnd(),
		chars.slice(split).join('').trimStart(),
	];
	return lines.every(Boolean) ? lines : [text];
}
