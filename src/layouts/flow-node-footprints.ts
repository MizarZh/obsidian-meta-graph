import { truncateLabel, wrapFlowLabel } from '@/graph/label-text';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import type { LabelPosition } from '@/core/types';
import { FLOW_GROUP_TITLE_RESERVE_SCALE } from '@/layouts/flow-group-frame';

export interface FlowNodeFootprint {
	width: number;
	height: number;
}

/** Text frames reserve their own dimensions only in the experimental mode. */
export function createFlowTextBoxFootprints(
	graph: RuntimeGraph,
): Map<string, FlowNodeFootprint> {
	const footprints = new Map<string, FlowNodeFootprint>();
	graph.forEachNode((id, node) => {
		if (!node.flowTextBox || node.isBend) return;
		footprints.set(id, {
			width: Math.max(120, node.flowTextBox.width + 32),
			height: Math.max(44, node.flowTextBox.height + 32),
		});
	});
	return footprints;
}

/** Directional envelopes: label width must not become node height.
 * Measuring is injected so layout code stays DOM-independent. */
export function createFlowNodeFootprints(
	graph: RuntimeGraph,
	labelSize: number,
	labelOffset: number,
	measureText: (text: string) => number,
	position: LabelPosition = 'right',
	scaleLabelsWithZoom = false,
	reserveLabels = true,
	labelMaxWidth?: number,
): Map<string, FlowNodeFootprint> {
	const footprints = new Map<string, FlowNodeFootprint>();
	// Wrapping scores individual characters. Reuse widths for this font and solve.
	const widths = new Map<string, number>();
	const measure = (text: string): number => {
		const cached = widths.get(text);
		if (cached !== undefined) return cached;
		const width = measureText(text);
		widths.set(text, width);
		return width;
	};
	graph.forEachNode((id, node) => {
		if (node.isBend || node.hidden) return;
		const radius = Math.max(0, node.size) + 4;
		const hasLabel = reserveLabels && !!node.label;
		const textScale = scaleLabelsWithZoom
			? 1 / Math.sqrt(FLOW_GROUP_TITLE_RESERVE_SCALE)
			: 1 / FLOW_GROUP_TITLE_RESERVE_SCALE;
		const gap =
			(Math.max(0, labelOffset * labelSize * 0.5) + 6) /
			FLOW_GROUP_TITLE_RESERVE_SCALE;
		const lines = !hasLabel
			? []
			: labelMaxWidth === 0
				? wrapFlowLabel(node.label, measure, labelSize)
				: [truncateLabel(node.label, labelMaxWidth ?? 0, measure)];
		const width = hasLabel
			? Math.max(0, ...lines.map(measure)) * textScale +
				8 / FLOW_GROUP_TITLE_RESERVE_SCALE
			: 0;
		const height = hasLabel
			? labelSize *
					(lines.length > 1 ? lines.length * 1.2 : 1) *
					textScale +
				8 / FLOW_GROUP_TITLE_RESERVE_SCALE
			: 0;
		let halfWidth = radius,
			halfHeight = radius;
		if (hasLabel) {
			if (node.labelRotation) {
				const angle = node.labelRotation;
				halfWidth =
					radius +
					gap +
					Math.abs(Math.cos(angle)) * width +
					Math.abs(Math.sin(angle)) * height;
				halfHeight =
					radius +
					gap +
					Math.abs(Math.sin(angle)) * width +
					Math.abs(Math.cos(angle)) * height;
			} else if (position === 'top' || position === 'bottom') {
				halfWidth = Math.max(radius, width / 2);
				halfHeight = radius + gap + height;
			} else if (position === 'center') {
				halfWidth = Math.max(radius, width / 2);
				halfHeight = Math.max(radius, height / 2);
			} else {
				halfWidth = radius + gap + width;
				halfHeight = Math.max(radius, height / 2);
			}
		}
		footprints.set(id, {
			width: Math.max(120, halfWidth * 2),
			height: Math.max(44, halfHeight * 2),
		});
	});
	return footprints;
}
