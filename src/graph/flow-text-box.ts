import type {
	GraphPosition,
	RuntimeGraph,
} from '@/graph/model/graphology-adapter';
import { truncateLabel } from '@/graph/label-text';

export const FLOW_TEXT_FONT = 'Arial, sans-serif';

export interface FlowTextBox {
	text: string;
	width: number;
	height: number;
	fontSize: number;
	bold: boolean;
	italic: boolean;
}

export interface FlowTextBoxOptions {
	labelSize: number;
	labelBold: boolean;
	labelItalic: boolean;
	labelMaxWidth?: number;
}

export function createFlowTextBox(
	label: string,
	options: FlowTextBoxOptions,
	measure: (text: string) => number,
): FlowTextBox {
	const fontSize = Math.max(1, options.labelSize);
	const text =
		truncateLabel(label, options.labelMaxWidth ?? 0, measure) ||
		(label ? '…' : '');
	return {
		text,
		width: Math.max(32, measure(text) + 20),
		height: Math.max(24, fontSize * 1.4 + 12),
		fontSize,
		bold: options.labelBold,
		italic: options.labelItalic,
	};
}

/** Measures only when names/font settings change, never on pointer motion. */
export function syncFlowTextBoxes(
	graph: RuntimeGraph,
	options: FlowTextBoxOptions,
	document?: Document,
): void {
	if (!graph.someNode((_id, node) => Boolean(node.flowTextBox))) return;
	const context = document?.createElement('canvas').getContext('2d');
	if (context)
		context.font = `${options.labelItalic ? 'italic' : 'normal'} ${options.labelBold ? 'bold' : 'normal'} ${options.labelSize}px ${FLOW_TEXT_FONT}`;
	const measure = (text: string) =>
		context?.measureText(text).width ??
		Array.from(text).reduce(
			(width, char) =>
				width +
				options.labelSize * (char.charCodeAt(0) > 255 ? 1 : 0.6),
			0,
		);
	graph.forEachNode((_id, node) => {
		if (node.flowTextBox && !node.isBend) {
			// Silent runtime update: callers explicitly refresh the renderer.
			node.flowTextBox = createFlowTextBox(node.label, options, measure);
		}
	});
}

export function isInsideFlowTextBox(
	point: GraphPosition,
	center: GraphPosition,
	box: Pick<FlowTextBox, 'width' | 'height'>,
	scale = 1,
	padding = 0,
): boolean {
	return (
		Math.abs(point.x - center.x) <= (box.width * scale) / 2 + padding &&
		Math.abs(point.y - center.y) <= (box.height * scale) / 2 + padding
	);
}

/** Clip sampled layout/curve paths against actual rectangles, including bends
 * inside a node. The source/target snapshots remain unchanged. */
export function clipFlowTextBoxRoute(
	points: readonly GraphPosition[],
	source: GraphPosition,
	target: GraphPosition,
	sourceBox: Pick<FlowTextBox, 'width' | 'height'>,
	targetBox: Pick<FlowTextBox, 'width' | 'height'>,
	scale = 1,
): GraphPosition[] {
	const trim = (
		path: readonly GraphPosition[],
		center: GraphPosition,
		box: Pick<FlowTextBox, 'width' | 'height'>,
	): GraphPosition[] => {
		const index = path.findIndex(
			(point) => !isInsideFlowTextBox(point, center, box, scale),
		);
		if (index < 0) return [];
		if (index === 0) return [...path];
		const from = path[index - 1]!;
		const to = path[index]!;
		const dx = to.x - from.x,
			dy = to.y - from.y;
		const tx =
			dx === 0
				? Infinity
				: (center.x +
						(Math.sign(dx) * box.width * scale) / 2 -
						from.x) /
					dx;
		const ty =
			dy === 0
				? Infinity
				: (center.y +
						(Math.sign(dy) * box.height * scale) / 2 -
						from.y) /
					dy;
		const t = Math.max(0, Math.min(1, tx, ty));
		return [
			{ x: from.x + dx * t, y: from.y + dy * t },
			...path.slice(index),
		];
	};
	const start = trim(points, source, sourceBox);
	return trim(start.reverse(), target, targetBox).reverse();
}

/** Badge size follows a fixed graph-space glyph, never the note-name width. */
export function flowTextBoxBadgeAnchor(
	center: GraphPosition,
	box: FlowTextBox,
	screenScale: number,
) {
	return {
		...center,
		radius: 8 * screenScale,
		halfWidth: (box.width * screenScale) / 2,
		halfHeight: (box.height * screenScale) / 2,
	};
}
