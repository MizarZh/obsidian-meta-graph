import type { EdgeProgramType } from 'sigma/rendering';
import type {
	EdgeDisplayData,
	NodeDisplayData,
	RenderParams,
} from 'sigma/types';
import { createNormalizationFunction } from 'sigma/utils';
import type {
	RuntimeEdgeAttributes,
	RuntimeNodeAttributes,
} from '@/graph/model/graphology-adapter';
import type { PlanarEdgeRoute } from '@/layouts/planar-geometry';

type Program = EdgeProgramType<RuntimeNodeAttributes, RuntimeEdgeAttributes>;
type Instance = InstanceType<Program>;
type Normalize = ReturnType<typeof createNormalizationFunction>;

interface RoutedData extends EdgeDisplayData {
	layoutRoute: PlanarEdgeRoute;
	strokeType: string;
	arrowType?: string;
}
interface Slot {
	id: number;
	source: NodeDisplayData;
	target: NodeDisplayData;
	data: RoutedData;
	strokeOffset: number;
	arrowOffset: number;
}

/**
 * One Sigma item (and picking ID) per relationship. Expand its polyline only
 * into the existing stroke and arrow GPU buffers. Panning reuses the buffers,
 * and partial refresh rewrites just the affected slots.
 */
export function createRoutedEdgeProgram(
	types: Record<string, Program>,
): Program {
	const order = Object.keys(types);
	return class {
		readonly drawLabel: Instance['drawLabel'] = (
			context,
			edge,
			source,
			target,
			settings,
		) => {
			if (!edge.label) return;
			const path = (edge as unknown as RoutedData).layoutRoute;
			const index =
				path.labelSegment ?? Math.floor((path.commands.length - 1) / 2);
			const sigma = this.args[2];
			const from =
				index > 0
					? {
							...source,
							...sigma.graphToViewport(
								path.commands[index - 1]!.to,
							),
							size: sigma.scaleSize(0.01),
						}
					: source;
			const to =
				index < path.commands.length - 1
					? {
							...target,
							...sigma.graphToViewport(path.commands[index]!.to),
							size: sigma.scaleSize(0.01),
						}
					: target;
			settings.defaultDrawEdgeLabel(context, edge, from, to, settings);
		};
		private readonly programs = new Map<string, Instance>();
		private readonly args: ConstructorParameters<Program>;
		private slots: Slot[] = [];
		private normalize?: Normalize;
		private allocate = false;

		constructor(...args: ConstructorParameters<Program>) {
			this.args = args;
		}

		reallocate(capacity: number): void {
			if (!capacity && !this.slots.length) return;
			if (!capacity) {
				for (const program of this.programs.values())
					program.reallocate(0);
			}
			this.slots = new Array<Slot>(capacity);
			this.allocate = true;
		}

		process(
			id: number,
			offset: number,
			source: NodeDisplayData,
			target: NodeDisplayData,
			raw: EdgeDisplayData,
		): void {
			const data = raw as RoutedData;
			const old = this.slots[offset];
			if (
				old &&
				!this.allocate &&
				old.data.layoutRoute === data.layoutRoute &&
				old.data.hidden === data.hidden &&
				old.data.strokeType === data.strokeType &&
				old.data.arrowType === data.arrowType
			) {
				old.id = id;
				old.source = source;
				old.target = target;
				old.data = data;
				if (!data.hidden) this.write(old);
				return;
			}
			this.slots[offset] = {
				id,
				source,
				target,
				data,
				strokeOffset: 0,
				arrowOffset: 0,
			};
			this.allocate = true;
		}

		private rebuild(): void {
			const sigma = this.args[2];
			this.normalize = createNormalizationFunction(
				sigma.getCustomBBox() ?? sigma.getBBox(),
			);
			const counts = new Map<string, number>();
			for (const slot of this.slots) {
				if (slot.data.hidden) continue;
				const { strokeType, arrowType, layoutRoute } = slot.data;
				slot.strokeOffset = counts.get(strokeType) ?? 0;
				counts.set(
					strokeType,
					slot.strokeOffset +
						layoutRoute.commands.length -
						(arrowType ? 1 : 0),
				);
				if (arrowType) {
					slot.arrowOffset = counts.get(arrowType) ?? 0;
					counts.set(arrowType, slot.arrowOffset + 1);
				}
			}
			for (const name of order) {
				const count = counts.get(name) ?? 0;
				let program = this.programs.get(name);
				if (count && !program) {
					program = new types[name]!(...this.args);
					this.programs.set(name, program);
				}
				program?.reallocate(count);
			}
			for (const slot of this.slots)
				if (!slot.data.hidden) this.write(slot);
			this.allocate = false;
		}

		private write({
			id,
			source,
			target,
			data,
			strokeOffset,
			arrowOffset,
		}: Slot): void {
			const { layoutRoute: path, strokeType, arrowType } = data;
			const stroke = this.programs.get(strokeType);
			const arrow = arrowType ? this.programs.get(arrowType) : undefined;
			const last = path.commands.length - 1;
			const tip = path.arrowSegment ?? last;
			let from = source;
			for (let i = 0; i <= last; i++) {
				// Intermediate vertices are geometry, never visible or pickable nodes.
				let to = target;
				if (i !== last) {
					const { x, y } = this.normalize!(path.commands[i]!.to);
					to = { x, y, size: 0.01, hidden: false } as NodeDisplayData;
				}
				if (arrow && i === tip)
					arrow.process(id, arrowOffset, from, to, data);
				else stroke!.process(id, strokeOffset++, from, to, data);
				from = to;
			}
		}

		render(params: RenderParams): void {
			if (!this.slots.length) return;
			if (this.allocate) this.rebuild();
			for (const name of order) this.programs.get(name)?.render(params);
		}

		kill(): void {
			for (const program of this.programs.values()) program.kill();
			this.programs.clear();
			this.slots = [];
		}
	};
}
