import { packFlowBranches } from '@/layouts/stable-flow-branches';
import { alignFlowNeighbors } from '@/layouts/stable-flow-affinity';
import type { ChartGroupDefinition, FlowDirection } from '@/core/types';
import type {
	GraphPosition,
	RuntimeGraph,
} from '@/graph/model/graphology-adapter';
import {
	FLOW_GROUP_BASE_PADDING,
	getFlowGroupHeaderHeight,
	getFlowGroupMinimumWidth,
} from '@/layouts/flow-group-frame';
import type { FlowNodeFootprint } from '@/layouts/flow-node-footprints';
import {
	scaleLayoutGroupPadding,
	type FlowGroupGeometry,
} from '@/layouts/group-geometry';
import {
	orderStableFlow,
	type FlowLayerNode,
} from '@/layouts/stable-flow-order';
import type { StableLayoutOptions } from '@/layouts/stable-layout';

export interface FlowCell extends FlowLayerNode {
	branch?: number;
	primary: number;
	cross: number;
	span: number;
	width: number;
	height: number;
}

export interface StableFlowGrid {
	cells: Map<string, FlowCell>;
	/** Centers of the free channels between consecutive layers. */
	gutters: number[];
	step: number;
	minSpacing: number;
	layerGap: number;
	laneGap: number;
	point: (primary: number, cross: number) => GraphPosition;
	groups: FlowGroupGeometry[];
	conflictCount: number;
}

function flowAxis(direction: FlowDirection) {
	// Positive graph Y points up on screen.
	switch (direction) {
		case 'LR':
			return (p: number, c: number) => ({ x: p, y: -c });
		case 'RL':
			return (p: number, c: number) => ({ x: -p, y: -c });
		case 'TD':
			return (p: number, c: number) => ({ x: c, y: -p });
		case 'DT':
			return (p: number, c: number) => ({ x: c, y: p });
	}
}

export function createStableFlowGrid(
	graph: RuntimeGraph,
	options: StableLayoutOptions,
): StableFlowGrid {
	const groups = options.groups ?? [];
	const ownership = options.groupByNode;
	const groupOrder = new Map(groups.map((group, i) => [group.id, i + 1]));
	const band = (id: string) => groupOrder.get(ownership?.get(id) ?? '') ?? 0;
	const { nodes, conflictCount } = orderStableFlow(
		graph,
		options.flowRelationRules ?? [],
		(id) => band(id) * 4,
		!groups.length,
	);
	const aligned = !groups.length && alignFlowNeighbors(graph, nodes);
	const horizontal =
		options.flowDirection === 'LR' || options.flowDirection === 'RL';
	const point = flowAxis(options.flowDirection);
	const layerGap = 104 * options.flowLayerSpacing;
	const laneGap = 60 * options.flowLaneSpacing;
	// A name changing by a few characters should not change the whole grid.
	// Wider frames reserve additional slots only where they are needed.
	const nominalWidth = options.flowNodeFootprints?.size ? 344 : 120;
	const step = (horizontal ? 44 : nominalWidth) + laneGap;
	const sizes: number[] = [];
	const cells = new Map<string, FlowCell>();
	const bands = new Map<number, Map<number, FlowCell[]>>();
	// Give disconnected notes a small side block on deep flows. This keeps
	// their insertion independent of the width and order of the main ranks.
	const blockHeight = Math.min(4, (nodes.at(-1)?.layer ?? 0) + 1);
	let isolated = 0;
	for (const node of nodes) {
		const side = aligned && blockHeight >= 3 && node.ideal === -Infinity;
		if (side) {
			node.layer = isolated++ % blockHeight;
			node.ideal = 0;
		}
		const footprint: FlowNodeFootprint | undefined =
			options.flowNodeFootprints?.get(node.id);
		const diameter = graph.getNodeAttribute(node.id, 'size') * 2 + 8;
		const width = Math.max(footprint?.width ?? 120, diameter);
		const height = Math.max(footprint?.height ?? 44, diameter);
		sizes[node.layer] = Math.max(
			sizes[node.layer] ?? (horizontal ? nominalWidth : 44),
			horizontal ? width : height,
		);
		const span = Math.max(
			1,
			Math.ceil(((horizontal ? height : width) + laneGap) / step),
		);
		const cell = { ...node, width, height, span, primary: 0, cross: 0 };
		cells.set(node.id, cell);
		const index = side ? 1 : band(node.id);
		let columns = bands.get(index);
		if (!columns)
			bands.set(index, (columns = new Map<number, FlowCell[]>()));
		const column = columns.get(node.layer);
		if (column) column.push(cell);
		else columns.set(node.layer, [cell]);
	}
	let minSpacing = Infinity;
	const centers: number[] = [];
	const gutters: number[] = [];
	let start = -(sizes[0] ?? 0) / 2;
	for (const [i, size] of sizes.entries()) {
		centers[i] = start + size / 2;
		if (i > 0)
			minSpacing = Math.min(minSpacing, centers[i] - centers[i - 1]!);
		gutters[i] = start + size + layerGap / 2;
		start += size + layerGap;
	}

	const frames: FlowGroupGeometry[] = [];
	let lastEnd = -Infinity;
	for (const index of [...bands.keys()].sort((a, b) => a - b)) {
		const columns = bands.get(index)!;
		const members: FlowCell[] = [];
		for (const [i, column] of columns) {
			packColumn(column, step, aligned);
			for (let k = 1; k < column.length; k++)
				minSpacing = Math.min(
					minSpacing,
					column[k]!.cross - column[k - 1]!.cross,
				);
			for (const cell of column) {
				cell.primary = centers[i]!;
				members.push(cell);
			}
		}
		const group = groups[index - 1];
		const box = measureBand(
			members,
			point,
			group,
			group && options.flowTitleTextWidths?.get(group.id),
		);
		const first = horizontal ? -(box.y + box.height) : box.x;
		const shift =
			Math.max(0, Math.ceil((lastEnd + laneGap - first) / step)) * step;
		lastEnd = first + shift + (horizontal ? box.height : box.width);
		for (const cell of members) cell.cross += shift;
		if (group)
			frames.push({
				kind: 'flow-container',
				groupId: group.id,
				name: group.name,
				color: group.color,
				nodeIds: members.map((cell) => cell.id),
				...box,
				x: box.x + (horizontal ? 0 : shift),
				y: box.y - (horizontal ? shift : 0),
			});
	}
	if (aligned && blockHeight >= 3 && packFlowBranches(graph, cells, step)) {
		// Widths and layer coordinates are unchanged. Recheck cross-axis
		// distances after the branches have been reordered.
		minSpacing = Infinity;
		for (let i = 1; i < centers.length; i++)
			minSpacing = Math.min(minSpacing, centers[i]! - centers[i - 1]!);
		const rows: FlowCell[][] = [];
		for (const cell of cells.values()) (rows[cell.layer] ??= []).push(cell);
		for (const row of rows) {
			row.sort((a, b) => a.cross - b.cross);
			for (let i = 1; i < row.length; i++)
				minSpacing = Math.min(
					minSpacing,
					row[i]!.cross - row[i - 1]!.cross,
				);
		}
	}
	return {
		cells,
		gutters,
		step,
		minSpacing,
		layerGap,
		laneGap,
		point,
		groups: frames,
		conflictCount,
	};
}

/** In a column of single-slot notes, an insertion can advance each following
 * forward bound by at most one. The reverse pass gives the same guarantee
 * for earlier notes. Taking their midpoint retains order and clearance. */
function packColumn(column: FlowCell[], step: number, aligned: boolean): void {
	// Pack isolated notes outwards from the first connected note. They
	// never take part in the forward bound for the connected component.
	const targets = column.map((cell) =>
		Math.round(cell.ideal - (cell.span - 1) / 2),
	);
	const forward: number[] = [];
	let total = 0;
	let start = -Infinity;
	for (const [i, cell] of column.entries()) {
		const row = Math.max(targets[i]!, start);
		total += cell.span;
		forward.push(row);
		start = row + cell.span;
	}
	// Allow up to one empty lane per three occupied slots in compact mode.
	// Both offsets increase by zero or one on a single-slot insertion, as
	// does the prefix. Each bound therefore moves by at most one slot.
	const earliest = Math.floor((2 * total) / 3);
	const latest = Math.round(total / 3);
	let end = Infinity;
	let prefix = total;
	for (let i = column.length - 1; i >= 0; i--) {
		const cell = column[i]!;
		end = Math.min(targets[i]!, end - cell.span);
		const ideal = Math.floor((forward[i]! + end) / 2);
		prefix -= cell.span;
		// Sparse layers may follow their neighbors across the full chart.
		if (cell.ideal === -Infinity) {
			const neighbor = column[i + 1]!;
			cell.cross =
				neighbor.cross -
				step *
					((neighbor.span + cell.span) / 2 +
						(neighbor.ideal === -Infinity ? 0 : 1));
			continue;
		}
		const row = aligned
			? ideal
			: Math.max(prefix - earliest, Math.min(prefix - latest, ideal));
		cell.cross = (row + (cell.span - 1) / 2) * step;
	}
}

function measureBand(
	cells: FlowCell[],
	point: StableFlowGrid['point'],
	group?: ChartGroupDefinition,
	titleWidth?: number,
) {
	let minX = Infinity,
		minY = Infinity,
		maxX = -Infinity,
		maxY = -Infinity;
	for (const cell of cells) {
		const { x, y } = point(cell.primary, cell.cross);
		minX = Math.min(minX, x - cell.width / 2);
		maxX = Math.max(maxX, x + cell.width / 2);
		minY = Math.min(minY, y - cell.height / 2);
		maxY = Math.max(maxY, y + cell.height / 2);
	}
	const padding = group
		? FLOW_GROUP_BASE_PADDING + 48 * scaleLayoutGroupPadding(group.padding)
		: 0;
	const header = group ? getFlowGroupHeaderHeight(group.shape) : 0;
	let width = Math.max(
		maxX - minX + padding * 2,
		group ? getFlowGroupMinimumWidth(group.name, titleWidth) : 0,
	);
	let height = maxY - minY + padding * 2 + header;
	if (group?.shape === 'circle') width = height = Math.hypot(width, height);
	return {
		x: (minX + maxX - width) / 2,
		y: (minY + maxY + header - height) / 2,
		width,
		height,
	};
}
