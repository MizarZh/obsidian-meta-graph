import {
	LABEL_PADDING_X,
	LABEL_PADDING_Y,
	LABEL_CORNER_RADIUS,
} from '@/graph/renderers/renderer-label-style';
import { FLOW_TEXT_FONT, type FlowTextBox } from '@/graph/flow-text-box';
import { type NodeHoverDrawingFunction } from 'sigma/rendering';
import { truncateLabel, wrapFlowLabel } from '@/graph/label-text';
import type {
	EdgeLabelDrawingFunction,
	NodeLabelDrawingFunction,
} from 'sigma/rendering';
import type { NodeDisplayData } from 'sigma/types';
import type { LabelPosition } from '@/core/types';
import type {
	RuntimeEdgeAttributes,
	RuntimeNodeAttributes,
} from '@/graph/model/graphology-adapter';
import {
	getViewportNodeLabelBox,
	getRotatedNodeLabelBox,
	type SigmaLabelOccupancy,
} from '@/graph/renderers/sigma/sigma-label-geometry';
import { CanvasTextWidthCache } from '@/graph/renderers/sigma/canvas-text-metrics';

export function createNodeLabelDrawer(
	getRenderedLabelSize: (baseSize: number) => number,
	getOpacity: () => number,
	getLabelPosition: () => LabelPosition,
	getLabelOffset: () => number,
	getLabelColor: () => string,
	getLabelBackground: () => string,
	getLabelStyle: () => 'normal' | 'italic',
	textWidthCache: CanvasTextWidthCache,
	getMaxWidth: () => number = () => 0,
	scaleNodeSize: (size: number) => number = (size) => size,
	occupancy?: SigmaLabelOccupancy,
	avoidOverlap: () => boolean = () => true,
	canWrapFlow: () => boolean = () => getMaxWidth() === 0,
): NodeLabelDrawingFunction<RuntimeNodeAttributes, RuntimeEdgeAttributes> {
	const wrap = createFlowLineCache();
	return (context, data, settings) => {
		const box = (data as typeof data & { flowTextBox?: FlowTextBox })
			.flowTextBox;
		if (box) {
			if (data.hidden) return;
			context.save();
			context.font = `${box.italic ? 'italic' : 'normal'} ${box.bold ? 'bold' : 'normal'} ${scaleNodeSize(box.fontSize)}px ${FLOW_TEXT_FONT}`;
			context.textAlign = 'center';
			context.textBaseline = 'middle';
			context.fillStyle = getLabelColor();
			context.globalAlpha =
				(data as typeof data & { opacity?: number }).opacity ?? 1;
			context.fillText(box.text, data.x, data.y);
			context.restore();
			return;
		}
		const focus = (data as { focusLabel?: boolean }).focusLabel;
		const opacity = focus
			? ((data as { opacity?: number }).opacity ?? 1)
			: getOpacity();
		if (opacity === 0 || data.hidden || typeof data.label !== 'string')
			return;
		const maxWidth = getMaxWidth();
		if (maxWidth > 0) {
			const label = truncateLabel(
				data.label,
				getRenderedLabelSize(maxWidth),
				(text) =>
					textWidthCache.measure(context, text, {
						family: settings.labelFont,
						weight: settings.labelWeight,
						style: getLabelStyle(),
						size: getRenderedLabelSize(settings.labelSize),
					}),
			);
			if (label !== data.label) data = { ...data, label };
		}

		if (!data.label) {
			return;
		}

		const labelSize = getRenderedLabelSize(settings.labelSize);
		const labelStyle = getLabelStyle();
		const font = `${labelStyle} ${settings.labelWeight} ${labelSize}px ${settings.labelFont}`;
		const paddingX = LABEL_PADDING_X;
		const paddingY = LABEL_PADDING_Y;
		context.save();
		context.font = font;
		context.textBaseline = 'middle';
		const measure = (text: string) =>
			textWidthCache.measure(context, text, {
				family: settings.labelFont,
				weight: settings.labelWeight,
				style: labelStyle,
				size: labelSize,
			});
		const lines =
			(data as { flowLabel?: boolean }).flowLabel && canWrapFlow()
				? wrap(
						data.label,
						measure,
						labelSize,
						settings.labelFont,
						settings.labelWeight,
						labelStyle,
					)
				: undefined;
		const width =
			(lines ? Math.max(...lines.map(measure)) : measure(data.label)) +
			paddingX * 2;
		const height =
			(lines && lines.length > 1 ? labelSize * 2.4 : labelSize) +
			paddingY * 2;
		context.globalAlpha = opacity;
		drawNodeLabel(
			context,
			data,
			width,
			height,
			paddingX,
			getLabelPosition(),
			getLabelGap(labelSize, getLabelOffset()),
			getLabelBackground(),
			getLabelColor(),
			(!focus && (data.forceLabel || data.highlighted)) || !avoidOverlap()
				? undefined
				: occupancy,
			avoidOverlap(),
			lines,
			labelSize * 1.2,
		);
		context.restore();
	};
}

export function createNodeHoverDrawer(
	getRenderedLabelSize: (baseSize: number) => number,
	getOpacity: () => number,
	getLabelPosition: () => LabelPosition,
	getLabelOffset: () => number,
	getLabelColor: () => string,
	getLabelBackground: () => string,
	getLabelStyle: () => 'normal' | 'italic',
	textWidthCache: CanvasTextWidthCache,
	getMaxWidth: () => number = () => 0,
	scaleNodeSize: (size: number) => number = (size) => size,
	canWrapFlow: () => boolean = () => getMaxWidth() === 0,
	occupancy?: SigmaLabelOccupancy,
): NodeHoverDrawingFunction<RuntimeNodeAttributes, RuntimeEdgeAttributes> {
	const wrap = createFlowLineCache();
	return (context, data, settings) => {
		const box = (data as typeof data & { flowTextBox?: FlowTextBox })
			.flowTextBox;
		if (box) {
			if (data.hidden) return;
			context.save();
			context.font = `${box.italic ? 'italic' : 'normal'} ${box.bold ? 'bold' : 'normal'} ${scaleNodeSize(box.fontSize)}px ${FLOW_TEXT_FONT}`;
			context.textAlign = 'center';
			context.textBaseline = 'middle';
			context.fillStyle = getLabelColor();
			context.globalAlpha =
				(data as typeof data & { opacity?: number }).opacity ?? 1;
			context.fillText(box.text, data.x, data.y);
			context.restore();
			return;
		}
		// A pointer visiting a pinned neighbor must not draw it again at a second position.
		const focus = (data as { focusLabel?: boolean }).focusLabel;
		if (focus && !data.highlighted) return;
		// Sigma also calls this drawer for the raw pointer target. Only the
		// reducer's focus (hover, pin or selection) may outlast the zoom fade.
		// Bound the extra visibility by the node's style and trace opacity.
		const opacity = data.highlighted
			? Math.max(
					getOpacity(),
					(data as typeof data & { opacity?: number }).opacity ?? 1,
				)
			: getOpacity();
		if (opacity === 0 || data.hidden || typeof data.label !== 'string')
			return;
		const maxWidth = getMaxWidth();
		if (maxWidth > 0) {
			const label = truncateLabel(
				data.label,
				getRenderedLabelSize(maxWidth),
				(text) =>
					textWidthCache.measure(context, text, {
						family: settings.labelFont,
						weight: settings.labelWeight,
						style: getLabelStyle(),
						size: getRenderedLabelSize(settings.labelSize),
					}),
			);
			if (label !== data.label) data = { ...data, label };
		}

		if (typeof data.label !== 'string') return;

		const { labelFont: font, labelWeight: weight } = settings;
		const size = getRenderedLabelSize(settings.labelSize);
		const labelStyle = getLabelStyle();
		context.font = `${labelStyle} ${weight} ${size}px ${font}`;

		context.save();
		context.globalAlpha = opacity;
		context.fillStyle = getLabelBackground();
		context.shadowOffsetX = 0;
		context.shadowOffsetY = 0;
		context.shadowBlur = 8;
		context.shadowColor = 'rgba(0,0,0,0.4)';

		const paddingX = LABEL_PADDING_X;
		const paddingY = LABEL_PADDING_Y;
		const measure = (text: string) =>
			textWidthCache.measure(context, text, {
				family: font,
				weight,
				style: labelStyle,
				size,
			});
		const lines =
			(data as { flowLabel?: boolean }).flowLabel && canWrapFlow()
				? wrap(data.label, measure, size, font, weight, labelStyle)
				: undefined;
		const width =
			(lines ? Math.max(...lines.map(measure)) : measure(data.label)) +
			paddingX * 2;
		const height =
			(lines && lines.length > 1 ? size * 2.4 : size) + paddingY * 2;
		const placement = focus
			? occupancy?.highlightedPlacements.get(data.key as string)
			: undefined;
		drawNodeLabel(
			context,
			data,
			width,
			height,
			paddingX,
			placement?.side ?? getLabelPosition(),
			getLabelGap(size, getLabelOffset()) + (placement?.extraGap ?? 0),
			getLabelBackground(),
			getLabelColor(),
			undefined,
			true,
			lines,
			size * 1.2,
		);

		context.restore();
	};
}

export function createEdgeLabelDrawer(
	getRenderedLabelSize: (baseSize: number) => number,
	getOpacity: () => number,
	textWidthCache: CanvasTextWidthCache,
	getMaxWidth: () => number = () => 0,
): EdgeLabelDrawingFunction<RuntimeNodeAttributes, RuntimeEdgeAttributes> {
	return (context, edgeData, sourceData, targetData, settings) => {
		const opacity = getOpacity();
		if (opacity === 0) return;
		const label = edgeData.label
			? truncateLabel(
					edgeData.label,
					getMaxWidth() > 0 ? getRenderedLabelSize(getMaxWidth()) : 0,
					(text) =>
						textWidthCache.measure(context, text, {
							family: settings.edgeLabelFont,
							weight: settings.edgeLabelWeight,
							size: getRenderedLabelSize(settings.edgeLabelSize),
						}),
				)
			: edgeData.label;
		if (!label) return;
		const size = getRenderedLabelSize(settings.edgeLabelSize);
		const font = {
			family: settings.edgeLabelFont,
			weight: settings.edgeLabelWeight,
			size,
		};
		const sourceRadius = sourceData.size;
		const targetRadius = targetData.size;
		let sourceX = sourceData.x;
		let sourceY = sourceData.y;
		let targetX = targetData.x;
		let targetY = targetData.y;
		let deltaX = targetX - sourceX;
		let deltaY = targetY - sourceY;
		let distance = Math.hypot(deltaX, deltaY);
		if (distance < sourceRadius + targetRadius) return;
		sourceX += (deltaX * sourceRadius) / distance;
		sourceY += (deltaY * sourceRadius) / distance;
		targetX -= (deltaX * targetRadius) / distance;
		targetY -= (deltaY * targetRadius) / distance;
		deltaX = targetX - sourceX;
		deltaY = targetY - sourceY;
		distance = Math.hypot(deltaX, deltaY);
		const fitted = fitEdgeLabel(label, distance, (text) =>
			textWidthCache.measure(context, text, font),
		);
		if (!fitted) return;
		const textWidth = textWidthCache.measure(context, fitted, font);
		const midpoint = {
			x: (sourceX + targetX) / 2,
			y: (sourceY + targetY) / 2,
		};
		let angle: number;
		if (deltaX > 0) {
			angle =
				deltaY > 0
					? Math.acos(deltaX / distance)
					: Math.asin(deltaY / distance);
		} else {
			angle =
				deltaY > 0
					? Math.acos(deltaX / distance) + Math.PI
					: Math.asin(deltaX / distance) + Math.PI / 2;
		}
		const attribute = settings.edgeLabelColor.attribute;
		const attributeColor = attribute
			? (edgeData as unknown as Record<string, unknown>)[attribute]
			: undefined;
		const color =
			(typeof attributeColor === 'string' ? attributeColor : undefined) ??
			settings.edgeLabelColor.color ??
			'#000';

		context.save();
		context.globalAlpha = opacity;
		context.translate(midpoint.x, midpoint.y);
		context.rotate(angle);
		context.font = `${settings.edgeLabelWeight} ${size}px ${settings.edgeLabelFont}`;
		context.fillStyle = color;
		context.fillText(fitted, -textWidth / 2, edgeData.size / 2 + size);
		context.restore();
	};
}

export function fitEdgeLabel(
	label: string,
	availableWidth: number,
	measure: (text: string) => number,
): string | undefined {
	if (measure(label) <= availableWidth) return label;
	let low = 0;
	let high = label.length;
	let fitted = '';
	while (low <= high) {
		const middle = Math.floor((low + high) / 2);
		const candidate = `${label.slice(0, middle)}…`;
		if (measure(candidate) <= availableWidth) {
			fitted = candidate;
			low = middle + 1;
		} else {
			high = middle - 1;
		}
	}
	return fitted.length >= 4 ? fitted : undefined;
}

function drawNodeLabel(
	context: CanvasRenderingContext2D,
	data: Pick<NodeDisplayData, 'x' | 'y' | 'label' | 'size'> & {
		key?: string;
		focusLabel?: boolean;
		highlighted?: boolean;
		flowLabel?: boolean;
		labelRotation?: number;
		labelDirection?: 1 | -1;
	},
	width: number,
	height: number,
	paddingX: number,
	labelPosition: LabelPosition,
	labelGap: number,
	labelBackground: string,
	labelColor: string,
	occupancy?: SigmaLabelOccupancy,
	avoidOverlap = true,
	lines?: string[],
	lineHeight = 0,
): void {
	if (typeof data.label !== 'string') {
		return;
	}
	if (typeof data.labelRotation === 'number') {
		const direction = data.labelDirection ?? 1;
		const box = getRotatedNodeLabelBox(
			data.size,
			width,
			height,
			paddingX,
			labelGap,
			direction,
			labelPosition,
		);
		context.save();
		context.translate(data.x, data.y);
		context.rotate(data.labelRotation);
		context.textBaseline = 'middle';
		context.textAlign = box.textAlign;
		context.beginPath();
		drawRoundedRect(
			context,
			box.x,
			box.y,
			width,
			height,
			LABEL_CORNER_RADIUS,
		);
		context.fillStyle = labelBackground;
		context.fill();
		context.shadowBlur = 0;
		context.fillStyle = labelColor;
		context.fillText(data.label, box.textX, box.textY);
		context.restore();
		return;
	}

	// Sigma sets inline pixel dimensions in CSS coordinates, independent of DPR.
	const viewportWidth = Number.parseFloat(context.canvas?.style?.width);
	const viewportHeight = Number.parseFloat(context.canvas?.style?.height);
	const at = (position: LabelPosition, extraGap = 0) =>
		getViewportNodeLabelBox(
			data,
			width,
			height,
			paddingX,
			position,
			labelGap + extraGap,
			avoidOverlap ? viewportWidth : 0,
			viewportHeight,
		);
	let box = at(labelPosition);
	// Cull only after positioning. Leave room for glyph overhang and hover shadows.
	const margin = Math.max(32, height);
	if (
		viewportWidth > 0 &&
		viewportHeight > 0 &&
		(box.x + width < -margin ||
			box.y + height < -margin ||
			box.x > viewportWidth + margin ||
			box.y > viewportHeight + margin)
	)
		return;
	if (occupancy) {
		const focus = data.focusLabel;
		const fixed = !focus && data.flowLabel && labelPosition !== 'auto';
		const place = (candidate: typeof box, avoidNodes: boolean) =>
			occupancy.place(
				{ x: candidate.x, y: candidate.y, width, height },
				data.key,
				avoidNodes,
			);
		let chosen = labelPosition;
		let extraGap = 0;
		if (!place(box, !fixed)) {
			if (fixed || (!focus && labelPosition === 'center')) return;
			// Prefer an empty side, then allow crossing a dot before covering a name.
			const findSide = (avoidNodes: boolean, offset = 0) => {
				for (const side of [
					'right',
					'left',
					'top',
					'bottom',
				] as const) {
					if (
						avoidNodes &&
						!offset &&
						(side === labelPosition ||
							(labelPosition === 'auto' && side === 'right'))
					)
						continue;
					const candidate = at(side, offset);
					if (!place(candidate, avoidNodes)) continue;
					box = candidate;
					chosen = side;
					extraGap = offset;
					return true;
				}
				return false;
			};
			if (!findSide(true)) {
				if (!focus) return;
				// Try one more row, without unbounded searches in dense hubs.
				// If all placements collide, still paint at the preferred anchor.
				if (!findSide(true, height) && !findSide(false))
					findSide(false, height);
			}
		}
		if (focus && data.highlighted && data.key)
			occupancy.highlightedPlacements.set(data.key, {
				side: chosen,
				extraGap,
			});
	}
	context.textBaseline = 'middle';
	context.textAlign = box.textAlign;
	context.beginPath();
	drawRoundedRect(context, box.x, box.y, width, height, LABEL_CORNER_RADIUS);
	context.fillStyle = labelBackground;
	context.fill();
	context.shadowBlur = 0;
	context.fillStyle = labelColor;
	if (lines && lines.length === 2) {
		context.fillText(lines[0]!, box.textX, box.textY - lineHeight / 2);
		context.fillText(lines[1]!, box.textX, box.textY + lineHeight / 2);
	} else context.fillText(data.label, box.textX, box.textY);
}

function createFlowLineCache() {
	const cache = new Map<string, string[]>();
	return (
		text: string,
		measure: (text: string) => number,
		size: number,
		family: string,
		weight: string | number,
		style: string,
	) => {
		const key = [family, weight, style, text].join('\0');
		const cached = cache.get(key);
		if (cached) return cached;
		const lines = wrapFlowLabel(text, measure, size);
		if (cache.size >= 4096) cache.clear();
		cache.set(key, lines);
		return lines;
	};
}

function getLabelGap(labelSize: number, labelOffset: number): number {
	return Math.max(0, labelSize * labelOffset * 0.5);
}

function drawRoundedRect(
	context: CanvasRenderingContext2D,
	x: number,
	y: number,
	width: number,
	height: number,
	radius: number,
): void {
	const right = x + width;
	const bottom = y + height;
	context.moveTo(x + radius, y);
	context.lineTo(right - radius, y);
	context.quadraticCurveTo(right, y, right, y + radius);
	context.lineTo(right, bottom - radius);
	context.quadraticCurveTo(right, bottom, right - radius, bottom);
	context.lineTo(x + radius, bottom);
	context.quadraticCurveTo(x, bottom, x, bottom - radius);
	context.lineTo(x, y + radius);
	context.quadraticCurveTo(x, y, x + radius, y);
	context.closePath();
}
