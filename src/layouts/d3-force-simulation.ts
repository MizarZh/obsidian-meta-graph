import {
	forceCollide,
	forceLink,
	forceSimulation,
	forceX,
	forceY,
	type Force,
	type Simulation,
	type SimulationLinkDatum,
	type SimulationNodeDatum,
} from 'd3-force';
import { createRepulsion, type Repulsion } from '@/layouts/force-repulsion';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';
import {
	getPlanarPerformance,
	type PlanarPerformance,
} from '@/graph/renderers/planar-performance';
import type { ForceSimulationRenderer } from '@/graph/renderers/renderer-contracts';
import {
	DEFAULT_GRAPH_FORCE_SETTINGS,
	type GraphForceSettings,
} from '@/layouts/force-layout';
import {
	collectGraphGroupMembers,
	createGraphGroupLinks,
	getGraphGroupTargetRadius,
} from '@/layouts/graph-group-layout';

interface ForceNode extends SimulationNodeDatum {
	id: string;
}

interface ForceLink extends SimulationLinkDatum<ForceNode> {
	source: string | ForceNode;
	target: string | ForceNode;
	isGroup?: boolean;
	span?: number;
}

const STEP_MS = 1000 / 90;
const MAX_STEPS_PER_FRAME = 4;

const COOLING_DELAY_MS = 12000;
const STABLE_FRAME_LIMIT = 8;
const ALPHA_STOP_THRESHOLD = 0.0015;

export class D3ForceSimulation {
	private simulation?: Simulation<ForceNode, ForceLink>;
	private repulsion?: Repulsion<ForceNode>;
	private opening?: {
		offsets: Map<string, { x: number; y: number }>;
		last: number;
		elapsed: number;
		frozen: boolean;
	};
	private dragHeat = 0;
	private releaseBoost = 0;
	private interactionTime?: number;
	private motionFrame?: number;
	private spring?: {
		node: ForceNode;
		neighbors: ForceNode[];
		offsetX: number;
		offsetY: number;
	};
	private mobility?: Map<string, number>;
	private nodes: ForceNode[] = [];
	private readonly nodesById = new Map<string, ForceNode>();
	private readonly neighborsById = new Map<string, Set<string>>();
	private draggedNodePosition?: { nodeId: string; x: number; y: number };
	private draggedNodeViewportTarget?: {
		nodeId: string;
		x: number;
		y: number;
	};
	private settleTimer?: number;
	private physicsTimer?: number;
	private stableFrameCount = 0;
	private forceMotionActive = false;
	private readonly draggedGroupNodes = new Set<string>();

	constructor(
		private readonly graph: RuntimeGraph,
		private readonly renderer: ForceSimulationRenderer,
		private readonly spacing = 1,
		private forceSettings: GraphForceSettings = DEFAULT_GRAPH_FORCE_SETTINGS,
		private readonly groupByNode: ReadonlyMap<string, string> = new Map(),
		private readonly onPosition?: (
			nodeId: string,
			position: { x: number; y: number },
		) => void,
		private readonly timerWindow?: Pick<
			Window,
			'setTimeout' | 'clearTimeout'
		> &
			Partial<
				Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'>
			>,
	) {
		this.rebuild();
	}

	setDragResponse(dragLinkForce: number, returnForce: number): void {
		// These coefficients are read only during a gesture. Updating them
		// does not require rebuilding the forces or waking a settled scene.
		this.forceSettings = {
			...this.forceSettings,
			dragLinkForce,
			returnForce,
		};
	}

	start(changedNodes?: ReadonlySet<string>, unfold = false): void {
		this.ensureSimulation();
		if (!this.draggedNodePosition && !this.draggedGroupNodes.size)
			this.mobility = changedNodes
				? this.localMobility(changedNodes)
				: undefined;
		(this.timerWindow ?? window).clearTimeout(this.settleTimer);
		const simulation = this.simulation;
		if (!simulation) {
			return;
		}
		simulation
			.alpha(
				Math.max(
					simulation.alpha(),
					this.draggedNodePosition ? this.dragHeat : 0.22,
				),
			)
			.alphaTarget(
				this.draggedNodePosition
					? Math.max(0.01, this.dragHeat)
					: this.draggedGroupNodes.size
						? 0.12
						: 0,
			);
		this.resume();
		this.stableFrameCount = 0;
		if (!this.forceMotionActive) {
			this.forceMotionActive = true;
			this.renderer.beginForceMotion();
		}
		if (unfold && this.nodes.length > 1) {
			const center = getGraphCenter(this.nodes);
			const offsets = new Map<string, { x: number; y: number }>();
			for (const node of this.nodes) {
				// Dense hubs start closer to their solved positions than leaves.
				const degree = this.neighborsById.get(node.id)?.size ?? 0;
				const amount = 0.46 + 0.19 / (1 + degree * 0.25);
				offsets.set(node.id, {
					x: (center.x - (node.x ?? center.x)) * amount,
					y: (center.y - (node.y ?? center.y)) * amount,
				});
			}
			this.opening = {
				offsets,
				last: performance.now(),
				elapsed: 0,
				frozen: false,
			};
			this.applyTick();
		}
		this.scheduleStop();
	}

	// Keep distant clusters at rest. A second ring transmits a weaker pull,
	// while spatial neighbors still move aside as the pointer crosses them.
	private localMobility(ids: Iterable<string>): Map<string, number> {
		const first = new Set(ids);
		const mobility = new Map<string, number>();
		for (const id of first) {
			mobility.set(id, 1);
			for (const n of this.neighborsById.get(id) ?? [])
				mobility.set(n, 1);
		}
		// Snapshot the first ring before appending the second.
		for (const id of Array.from(mobility.keys())) {
			for (const n of this.neighborsById.get(id) ?? []) {
				if (!mobility.has(n)) mobility.set(n, 0.64);
			}
		}
		return mobility;
	}

	drag(
		nodeId: string,
		position: { x: number; y: number },
		viewportPosition?: { x: number; y: number },
	): void {
		this.ensureSimulation();
		const node = this.nodesById.get(nodeId);
		if (!node) {
			return;
		}
		const continuing = this.draggedNodePosition?.nodeId === nodeId;
		if (!continuing) {
			if (this.opening) {
				this.opening.frozen = true;
				this.opening.offsets.delete(nodeId);
			}
			this.renderer.holdForceDragBounds?.();
			this.mobility = this.localMobility([nodeId]);
			this.interactionTime = performance.now();
			this.captureSpring(node);
		}
		const distance =
			this.spacing * Math.max(0.1, this.forceSettings.linkDistance / 100);
		if (
			Math.hypot(
				position.x - (node.x ?? position.x),
				position.y - (node.y ?? position.y),
			) > distance
		)
			this.repulsion?.invalidate();
		// Link stretch, not a velocity impulse per input event, moves neighbors.
		this.releaseBoost = 1;
		this.dragHeat = Math.min(0.38, 0.18 * this.forceSettings.dragLinkForce);
		this.draggedNodePosition = { nodeId, x: position.x, y: position.y };
		this.draggedNodeViewportTarget = viewportPosition
			? { nodeId, x: viewportPosition.x, y: viewportPosition.y }
			: undefined;
		node.fx = position.x;
		node.fy = position.y;
		node.x = position.x;
		node.y = position.y;
		node.vx = 0;
		node.vy = 0;
		this.start();
		// Publish immediately; pointer tracking must not wait for a physics tick.
		this.applyTick(false, node);
	}

	beginGroupDrag(
		positions: ReadonlyMap<string, { x: number; y: number }>,
	): void {
		this.ensureSimulation();
		for (const [id, position] of positions) {
			const node = this.nodesById.get(id);
			if (
				!node ||
				!Number.isFinite(position.x) ||
				!Number.isFinite(position.y)
			)
				continue;
			if (this.opening) {
				this.opening.frozen = true;
				this.opening.offsets.delete(id);
			}
			this.draggedGroupNodes.add(id);
			node.x = node.fx = position.x;
			node.y = node.fy = position.y;
			node.vx = node.vy = 0;
		}
		if (!this.draggedGroupNodes.size) return;
		this.renderer.holdForceDragBounds?.();
		this.mobility = undefined;
		this.spring = undefined;
		this.start();
		this.applyTick();
	}

	moveGroupDrag(delta: { x: number; y: number }): boolean {
		if (!this.draggedGroupNodes.size) return false;
		for (const id of this.draggedGroupNodes) {
			const node = this.nodesById.get(id);
			if (!node) continue;
			node.x = node.fx = (node.fx ?? node.x ?? 0) + delta.x;
			node.y = node.fy = (node.fy ?? node.y ?? 0) + delta.y;
			node.vx = node.vy = 0;
		}
		this.start();
		this.applyTick();
		return true;
	}

	releaseGroup(): void {
		if (!this.draggedGroupNodes.size) return;
		for (const id of this.draggedGroupNodes) {
			const node = this.nodesById.get(id);
			if (node) {
				node.fx = null;
				node.fy = null;
			}
			if (this.graph.hasNode(id))
				this.graph.setNodeAttribute(id, 'fixed', false);
		}
		this.draggedGroupNodes.clear();
		this.simulation?.alphaTarget(0);
		this.resume();
		this.scheduleStop();
	}

	release(nodeId: string): void {
		this.ensureSimulation();
		const node = this.nodesById.get(nodeId);
		if (node) {
			node.fx = null;
			node.fy = null;
		}
		if (this.graph.hasNode(nodeId)) {
			this.graph.setNodeAttribute(nodeId, 'fixed', false);
		}
		if (this.draggedNodePosition?.nodeId === nodeId) {
			this.draggedNodePosition = undefined;
			this.interactionTime = performance.now();
			if (this.spring && this.simulation)
				this.simulation.alpha(Math.max(0.28, this.simulation.alpha()));
		}
		if (this.draggedNodeViewportTarget?.nodeId === nodeId) {
			this.draggedNodeViewportTarget = undefined;
		}
		this.simulation?.alphaTarget(0);
		this.resume();
		this.scheduleStop();
	}

	stop(): void {
		this.opening = undefined;
		(this.timerWindow ?? window).clearTimeout(this.settleTimer);
		this.settleTimer = undefined;
		if (this.physicsTimer !== undefined) {
			(this.timerWindow ?? window).clearTimeout(this.physicsTimer);
			this.physicsTimer = undefined;
		}
		if (this.motionFrame !== undefined) {
			(this.timerWindow ?? window).cancelAnimationFrame?.(
				this.motionFrame,
			);
			this.motionFrame = undefined;
		}
		this.interactionTime = undefined;
		this.spring = undefined;
		this.simulation?.stop();
		this.repulsion?.dispose();
		this.repulsion = undefined;
		this.mobility = undefined;
		this.simulation = undefined;
		for (const id of this.draggedGroupNodes) {
			if (this.graph.hasNode(id))
				this.graph.setNodeAttribute(id, 'fixed', false);
		}
		this.draggedGroupNodes.clear();
		if (
			this.draggedNodePosition &&
			this.graph.hasNode(this.draggedNodePosition.nodeId)
		) {
			this.graph.setNodeAttribute(
				this.draggedNodePosition.nodeId,
				'fixed',
				false,
			);
		}
		this.draggedNodePosition = undefined;
		this.draggedNodeViewportTarget = undefined;
		this.stableFrameCount = 0;
		if (this.forceMotionActive) {
			this.forceMotionActive = false;
			this.renderer.endForceMotion();
		}
		this.renderer.clearHeldBounds();
	}

	// Remember link vectors relative to the neighborhood. The equilibrium
	// travels with the neighbors, so a slow drag can reposition the cluster.
	private captureSpring(node: ForceNode): void {
		this.spring = undefined;
		const neighbors: ForceNode[] = [];
		let x = 0,
			y = 0;
		for (const id of this.neighborsById.get(node.id) ?? []) {
			const other = this.nodesById.get(id);
			if (!other || other === node) continue;
			neighbors.push(other);
			x += other.x!;
			y += other.y!;
		}
		if (!neighbors.length || !this.forceSettings.linkForce) return;
		this.spring = {
			node,
			neighbors,
			offsetX: node.x! - x / neighbors.length,
			offsetY: node.y! - y / neighbors.length,
		};
	}
	private relaxLinks(alpha: number): void {
		if (!this.spring || this.draggedNodePosition) return;
		const { node, neighbors, offsetX, offsetY } = this.spring;
		let x = 0,
			y = 0;
		for (const other of neighbors) {
			x += other.x!;
			y += other.y!;
		}
		const gain =
			alpha *
			Math.min(
				0.22,
				0.095 *
					this.forceSettings.linkForce *
					this.forceSettings.returnForce,
			);
		node.vx! += (x / neighbors.length + offsetX - node.x!) * gain;
		node.vy! += (y / neighbors.length + offsetY - node.y!) * gain;
	}

	private resume(): void {
		const simulation = this.simulation;
		if (!simulation) return;
		const large = this.nodes.length >= 1000;
		if (!large && this.interactionTime === undefined) {
			simulation.restart();
			return;
		}
		simulation.stop();
		if (this.physicsTimer !== undefined || this.motionFrame !== undefined)
			return;
		const host = this.timerWindow ?? window;
		const period = this.nodes.length >= 4000 ? 40 : 1000 / 30;
		const schedule = (delay: number) => {
			if (!large && host.requestAnimationFrame)
				this.motionFrame = host.requestAnimationFrame(advance);
			else this.physicsTimer = host.setTimeout(advance, delay);
		};
		const advance = () => {
			if (this.simulation !== simulation) return;
			this.physicsTimer = undefined;
			this.motionFrame = undefined;
			const now = performance.now();
			let steps = 1;
			if (this.interactionTime !== undefined) {
				// Retain fractional time but discard long stalls instead of replaying
				// a background tab's entire backlog on the next frame.
				const elapsed = Math.max(0, now - this.interactionTime);
				steps = Math.min(
					MAX_STEPS_PER_FRAME,
					Math.floor(elapsed / STEP_MS),
				);
				this.interactionTime = now - (elapsed % STEP_MS);
			}
			if (steps) {
				simulation.tick(steps);
				simulation.on('tick')?.call(simulation);
			}
			if (
				this.simulation === simulation &&
				this.physicsTimer === undefined &&
				this.motionFrame === undefined
			)
				schedule(
					Math.max(
						4,
						(large ? period : STEP_MS) - (performance.now() - now),
					),
				);
		};
		schedule(0);
	}

	private ensureSimulation(): void {
		if (!this.simulation) {
			this.rebuild();
		}
	}

	private rebuild(): void {
		this.nodes = this.graph
			.nodes()
			.filter(
				(nodeId) =>
					!this.graph.getNodeAttribute(nodeId, 'isBend') &&
					!this.graph.getNodeAttribute(nodeId, 'hidden'),
			)
			.map((nodeId) => {
				const attributes = this.graph.getNodeAttributes(nodeId);
				return {
					id: nodeId,
					x: attributes.x,
					y: attributes.y,
				};
			});
		this.nodesById.clear();
		this.neighborsById.clear();
		for (const node of this.nodes) {
			this.nodesById.set(node.id, node);
		}
		const seenLinkKeys = new Set<string>();
		const graphLinks = this.graph
			.edges()
			.filter((edgeId) => !this.graph.getEdgeAttribute(edgeId, 'hidden'))
			.map((edgeId) => {
				const attributes = this.graph.getEdgeAttributes(edgeId);
				const source =
					attributes.logicalSource ?? this.graph.source(edgeId);
				const target =
					attributes.logicalTarget ?? this.graph.target(edgeId);
				const parallelKey =
					(attributes.parallelCount ?? 1) > 1
						? attributes.parallelGroupKey
						: undefined;
				const key = attributes.logicalEdgeId ?? parallelKey ?? edgeId;
				if (seenLinkKeys.has(key)) {
					return undefined;
				}
				seenLinkKeys.add(key);
				return { source, target };
			})
			.filter((link): link is { source: string; target: string } => {
				if (!link) {
					return false;
				}
				return (
					this.nodesById.has(link.source) &&
					this.nodesById.has(link.target)
				);
			});
		for (const link of graphLinks) {
			addNeighbor(this.neighborsById, link.source, link.target);
			addNeighbor(this.neighborsById, link.target, link.source);
		}
		const links: ForceLink[] = [
			...graphLinks.map((link) => ({
				...link,
				span: linkSpan(
					this.neighborsById.get(link.source)!,
					this.neighborsById.get(link.target)!,
				),
			})),
			...createGraphGroupLinks(
				this.groupByNode,
				this.nodesById.keys(),
			).map((link) => ({
				source: link.source,
				target: link.target,
				isGroup: true,
			})),
		];

		const center = getGraphCenter(this.nodes);
		const distance =
			Math.max(this.forceSettings.linkDistance / 100, 0.1) * this.spacing;
		// Short-range repulsion leaves space between communities without
		// pushing the whole graph beyond the original ForceAtlas viewport.
		const centerStrength = this.forceSettings.centerForce * 0.004;
		const linkStrength = Math.min(this.forceSettings.linkForce * 0.25, 1);
		const repelStrength =
			-this.forceSettings.repelForce * distance * distance * 0.002;
		const repelMinDistance = distance * 0.25;
		const repelMaxDistance = distance * 3;
		const charge = createRepulsion<ForceNode>(
			repelStrength,
			repelMinDistance,
			repelMaxDistance,
		);
		this.repulsion = charge;
		let solving: PlanarPerformance | undefined;
		let solveStarted = 0;
		this.simulation = forceSimulation<ForceNode, ForceLink>(this.nodes)
			// D3's timer calls its closed-over tick, not simulation.tick. The first
			// force and tick event bracket all forces plus velocity integration.
			.force('diagnostic-start', () => {
				if (solving) return;
				solving = getPlanarPerformance(this.renderer);
				if (solving) solveStarted = performance.now();
			})
			.force(
				'link',
				forceLink<ForceNode, ForceLink>(links)
					.id((node) => node.id)
					.distance((link) =>
						link.isGroup
							? distance * 0.65
							: distance * (link.span ?? 1),
					)
					.strength((link) =>
						link.isGroup
							? Math.max(linkStrength, 0.35)
							: linkStrength /
								Math.sqrt(
									Math.max(
										1,
										Math.min(
											this.neighborsById.get(
												typeof link.source === 'string'
													? link.source
													: link.source.id,
											)?.size ?? 1,
											this.neighborsById.get(
												typeof link.target === 'string'
													? link.target
													: link.target.id,
											)?.size ?? 1,
										),
									),
								),
					),
			)
			.force('charge', charge)
			.force(
				'collide',
				forceCollide<ForceNode>()
					.radius(Math.max(distance * 0.18, 0.01))
					.strength(0.7)
					.iterations(2),
			)
			.force('x', forceX(center.x).strength(centerStrength))
			.force('y', forceY(center.y).strength(centerStrength))
			.force(
				'group',
				createGraphGroupCohesionForce(this.groupByNode, distance),
			)
			.force('link-recovery', (alpha) => this.relaxLinks(alpha))
			.force('speed-limit', () => {
				const held =
					!!this.draggedNodePosition || !!this.draggedGroupNodes.size;
				// A deliberate hold should settle gently. Only the released
				// node can exceed the ordinary settling speed, never its neighbors.
				if (this.draggedNodePosition) this.releaseBoost *= 0.92;
				const ordinaryLimit = distance * (held ? 0.22 : 0.092);
				const releaseLimit =
					distance * (0.092 + 0.15 * this.releaseBoost);
				const pointer = this.draggedNodePosition;
				for (const node of this.nodes) {
					let mobility =
						this.mobility?.get(node.id) ?? (this.mobility ? 0 : 1);
					if (pointer && mobility < 1) {
						const separation = Math.hypot(
							(node.x ?? 0) - pointer.x,
							(node.y ?? 0) - pointer.y,
						);
						mobility = Math.max(
							mobility,
							Math.min(1, 1.4 - separation / distance),
						);
					}
					const vx = node.vx ?? 0,
						vy = node.vy ?? 0;
					const maximum =
						!held && node === this.spring?.node
							? releaseLimit
							: ordinaryLimit;
					const speed = Math.hypot(vx, vy);
					const scale =
						speed > maximum
							? Math.min(mobility, maximum / speed)
							: mobility;
					node.vx = vx * scale;
					node.vy = vy * scale;
				}
			})
			.alphaDecay(0.048)
			.alphaMin(ALPHA_STOP_THRESHOLD)
			.velocityDecay(0.29)
			.stop()
			.alpha(0)
			.on('tick', () => {
				if (solving && solving === getPlanarPerformance(this.renderer))
					solving.record(
						'simulationSolve',
						performance.now() - solveStarted,
					);
				solving = undefined;
				this.applyTick(true);
			})
			.on('end', () => this.finishSettling());
	}

	private applyTick(simulationTick = false, pointerNode?: ForceNode): void {
		const diagnostics = getPlanarPerformance(this.renderer);
		const started = diagnostics ? performance.now() : 0;
		diagnostics?.record(
			this.draggedGroupNodes.size
				? 'groupDragTick'
				: this.draggedNodePosition
					? 'nodeDragTick'
					: 'releasedTick',
		);
		this.syncDraggedNodeToViewportTarget();
		// Pointer events only move the pinned node. D3 publishes the other
		// positions once on the next simulation tick.
		if (pointerNode) {
			const { id, x, y } = pointerNode;
			if (
				x !== undefined &&
				y !== undefined &&
				Number.isFinite(x) &&
				Number.isFinite(y) &&
				this.graph.hasNode(id)
			) {
				this.graph.mergeNodeAttributes(id, { x, y, fixed: true });
				this.onPosition?.(id, { x, y });
				this.renderer.syncForcePositions?.(undefined);
			}
			diagnostics?.record(
				'simulationPublish',
				performance.now() - started,
			);
			return;
		}
		// Only the published graph unfolds. Physics and saved positions always
		// use the full layout, even if a rebuild interrupts the animation.
		const opening = this.opening;
		let remaining = 0;
		let minX = Infinity,
			maxX = -Infinity,
			minY = Infinity,
			maxY = -Infinity;
		if (opening) {
			const now = performance.now();
			if (simulationTick)
				opening.elapsed += Math.min(24, now - opening.last);
			opening.last = now;
			const t = Math.min(1, opening.elapsed / 520);
			remaining = (1 - t) ** 2 * (1 + 2 * t);
		}
		let maxDisplacement = 0;
		this.graph.updateEachNodeAttributes(
			(nodeId, attributes) => {
				const node = this.nodesById.get(nodeId);
				let x = node?.x,
					y = node?.y;
				if (
					x == null ||
					y == null ||
					!Number.isFinite(x) ||
					!Number.isFinite(y)
				)
					return attributes;
				const solvedX = x,
					solvedY = y;
				if (opening) {
					minX = Math.min(minX, x);
					maxX = Math.max(maxX, x);
					minY = Math.min(minY, y);
					maxY = Math.max(maxY, y);
					const offset = opening.offsets.get(nodeId);
					if (offset) {
						x += offset.x * remaining;
						y += offset.y * remaining;
					}
				}
				const held =
					nodeId === this.draggedNodePosition?.nodeId ||
					this.draggedGroupNodes.has(nodeId);
				if (
					x === attributes.x &&
					y === attributes.y &&
					(!held || attributes.fixed)
				)
					return attributes;
				maxDisplacement = Math.max(
					maxDisplacement,
					Math.hypot(x - attributes.x, y - attributes.y),
				);
				this.onPosition?.(nodeId, { x: solvedX, y: solvedY });
				return {
					...attributes,
					x,
					y,
					...(held ? { fixed: true } : {}),
				};
			},
			{ attributes: ['x', 'y', 'fixed'] },
		);
		if (opening) {
			if (!opening.frozen)
				this.renderer.setOpeningBounds?.(
					remaining && Number.isFinite(minX)
						? { x: [minX, maxX], y: [minY, maxY] }
						: null,
					!simulationTick,
				);
			if (!remaining) this.opening = undefined;
		}
		this.renderer.syncForcePositions?.(
			simulationTick ? 'simulation-tick' : undefined,
		);
		if (!this.opening) this.updateSettledState(maxDisplacement);
		diagnostics?.record('simulationPublish', performance.now() - started);
	}

	private syncDraggedNodeToViewportTarget(): void {
		const target = this.draggedNodeViewportTarget;
		if (!target) {
			return;
		}
		const node = this.nodesById.get(target.nodeId);
		if (!node) {
			this.draggedNodeViewportTarget = undefined;
			return;
		}
		const position = this.renderer.viewportToGraphPosition(target);
		node.fx = position.x;
		node.fy = position.y;
		node.x = position.x;
		node.y = position.y;
		this.draggedNodePosition = { nodeId: target.nodeId, ...position };
	}

	private scheduleStop(): void {
		(this.timerWindow ?? window).clearTimeout(this.settleTimer);
		if (this.draggedNodePosition || this.draggedGroupNodes.size) return;
		this.settleTimer = (this.timerWindow ?? window).setTimeout(() => {
			// Cool a long-running simulation smoothly; never stop a held node.
			if (this.draggedNodePosition || this.draggedGroupNodes.size) return;
			this.simulation
				?.alphaTarget(0)
				.alpha(Math.min(this.simulation.alpha(), 0.02));
		}, COOLING_DELAY_MS);
	}

	private updateSettledState(maxDisplacement: number): void {
		if (!this.forceMotionActive) return;
		if (this.draggedNodePosition || this.draggedGroupNodes.size) {
			this.stableFrameCount = 0;
			return;
		}
		const displacementThreshold = Math.max(this.spacing * 0.0025, 0.0001);
		this.stableFrameCount =
			maxDisplacement <= displacementThreshold
				? this.stableFrameCount + 1
				: 0;
		if (
			(this.simulation?.alpha() ?? 0) <= ALPHA_STOP_THRESHOLD ||
			this.stableFrameCount >= STABLE_FRAME_LIMIT
		) {
			this.finishSettling();
		}
	}

	private finishSettling(): void {
		if (!this.simulation && !this.forceMotionActive) return;
		this.stop();
	}
}

// Keep tightly linked neighborhoods together and give bridges more room.
// Bound intersection work on hub-to-hub links in dense graphs.
function linkSpan(a: Set<string>, b: Set<string>): number {
	const [small, large] = a.size < b.size ? [a, b] : [b, a];
	if (small.size <= 1) return 0.9;
	if (small.size > 32) return 1;
	let common = 0;
	for (const id of small) if (large.has(id)) common++;
	if (!common) return 1.35;
	return 0.94 - (0.34 * common) / (small.size - 1);
}

function getGraphCenter(nodes: ForceNode[]): { x: number; y: number } {
	let x = 0;
	let y = 0;
	let count = 0;
	for (const node of nodes) {
		if (typeof node.x === 'number' && typeof node.y === 'number') {
			x += node.x;
			y += node.y;
			count += 1;
		}
	}
	return count > 0 ? { x: x / count, y: y / count } : { x: 0, y: 0 };
}

function addNeighbor(
	neighborsById: Map<string, Set<string>>,
	source: string,
	target: string,
): void {
	let neighbors = neighborsById.get(source);
	if (!neighbors) {
		neighbors = new Set();
		neighborsById.set(source, neighbors);
	}
	neighbors.add(target);
}

function createGraphGroupCohesionForce(
	groupByNode: ReadonlyMap<string, string>,
	distance: number,
): Force<ForceNode, ForceLink> {
	let groups: ForceNode[][] = [];
	const force = ((alpha: number): void => {
		const strength = Math.min(alpha * 1.6, 0.45);
		if (strength <= 0) {
			return;
		}
		for (const members of groups) {
			if (members.length < 2) {
				continue;
			}
			const center = {
				x:
					members.reduce((sum, node) => sum + (node.x ?? 0), 0) /
					members.length,
				y:
					members.reduce((sum, node) => sum + (node.y ?? 0), 0) /
					members.length,
			};
			const targetRadius = getGraphGroupTargetRadius(
				members.length,
				distance,
			);
			for (const node of members) {
				const dx = center.x - (node.x ?? 0);
				const dy = center.y - (node.y ?? 0);
				const radius = Math.hypot(dx, dy);
				if (radius <= targetRadius || radius === 0) {
					continue;
				}
				const excess = (radius - targetRadius) / radius;
				node.vx = (node.vx ?? 0) + dx * excess * strength;
				node.vy = (node.vy ?? 0) + dy * excess * strength;
			}
		}
	}) as Force<ForceNode, ForceLink>;
	force.initialize = (nodes): void => {
		const nodesById = new Map(nodes.map((node) => [node.id, node]));
		groups = [
			...collectGraphGroupMembers(groupByNode, nodesById.keys()).values(),
		]
			.map((nodeIds) =>
				nodeIds.flatMap((nodeId) => {
					const node = nodesById.get(nodeId);
					return node ? [node] : [];
				}),
			)
			.filter((members) => members.length > 1);
	};
	return force;
}
