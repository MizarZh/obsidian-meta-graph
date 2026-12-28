import {
	projectSpriteBadge,
	onSceneBadgeFrame,
} from '@/graph/renderers/renderer-node-badge';
import type * as Three from 'three';
import type {
	LabelPosition,
	LinkArrowStyle,
	ManualLayoutConfig,
	ThreeLabelResolution,
} from '@/core/types';
import {
	type CubeFace,
	type CubeFaceId,
	RUBIK_FACE_COLORS,
	createCubeFaces,
	getCubeFace,
	getCubeFaceIdForNode,
	isCubeFaceId,
} from '@/graph/renderers/cube-3d/cube-faces';
import {
	resolveCubeDisplayPositions,
	shouldShowCubeLabel,
} from '@/graph/renderers/cube-3d/cube-display';
import {
	clamp,
	cubeFitDistance,
	getCubeLocalLabelPosition,
	getCubeLocalPosition,
	getFaceVisibilityOpacity as readFaceVisibilityOpacity,
} from '@/graph/renderers/cube-3d/cube-math';
import {
	CUBE_FACE_COORDINATE_LIMIT,
	CUBE_FACE_POINTER_LIMIT,
	CUBE_FACE_POSITION_SCALE,
} from '@/graph/renderers/cube-3d/cube-constants';
import {
	createCubeArrowTexture,
	createCubeNodeSprite,
} from '@/graph/renderers/cube-3d/cube-sprites';
import type { ThreeModule } from '@/graph/renderers/cube-3d/cube-three';
import { immediateNeighborhood } from '@/graph/model/neighborhood';
import type {
	RuntimeEdgeAttributes,
	RuntimeGraph,
} from '@/graph/model/graphology-adapter';
import { getCanonicalParallelLane } from '@/graph/model/parallel-edges';
import type { GraphPalette } from '@/graph/styles/graph-styles';
import {
	resolveThreeLabelStyle,
	type LabelThemeConfig,
} from '@/graph/renderers/renderer-label-style';
import {
	findClosestScreenNode,
	projectedToViewport,
	readViewportPosition,
} from '@/graph/renderers/renderer-interaction';
import {
	createThreeTextSprite,
	resolveThreeLabelPixelRatio,
} from '@/graph/renderers/renderer-labels';
import type { RendererCapabilities } from '@/graph/renderers/renderer-capabilities';
import type { Cube3DRendererOptions } from '@/graph/renderers/renderer-options';

interface CubeNodeObject {
	fullLabel?: boolean;
	id: string;
	faceId: CubeFaceId;
	x: number;
	y: number;
	color: string;
	opacity: number;
	mesh: Three.Sprite;
	label?: Three.Sprite;
}

interface Cube3DRendererRuntimeOptions extends Cube3DRendererOptions {
	three: ThreeModule;
}

export class Cube3DRenderer {
	private readonly three: ThreeModule;
	private graph: RuntimeGraph;
	private readonly container: HTMLElement;
	private palette: GraphPalette;
	readonly capabilities: RendererCapabilities = {
		kind: 'cube-3d',
		supportsGroupOverlay: false,
		supportsLayoutGroupGeometry: false,
		supportsManualLayout: true,
		supportsEdgePicking: false,
		supportsNodeDragging: true,
		supportsConnectionMoveScheduling: true,
		supportsExternal2DForceSimulation: false,
	};
	private readonly scene: Three.Scene;
	private readonly camera: Three.PerspectiveCamera;
	private readonly webgl: Three.WebGLRenderer;
	private readonly cubeGroup: Three.Group;
	private readonly nodeGroup: Three.Group;
	private readonly edgeGroup: Three.Group;
	private readonly faceEdgeGroup: Three.Group;
	private readonly labelGroup: Three.Group;
	private readonly raycaster: Three.Raycaster;
	private readonly pointer: Three.Vector2;
	private readonly nodeObjects = new Map<string, CubeNodeObject>();
	private readonly faceMeshes = new Map<CubeFaceId, Three.Mesh>();
	private readonly arrowTextures = new Map<string, Three.CanvasTexture>();
	private readonly edgeLineMaterials = new Set<
		InstanceType<ThreeModule['LineMaterial']>
	>();
	private cubeSize: number;
	private fitDistance: number;
	private cubeFreeCamera: boolean;
	private selectedNodeId?: string;
	private selectedGroupId?: string;
	private hoveredGroupId?: string;
	private hoveredNodeId?: string;
	private pinnedNodeId?: string;
	private hoveredNeighborhood = new Set<string>();
	private rotationPitch = -0.4;
	private rotationYaw = 0.65;
	private animationFrame: number | undefined;
	private zoomAnimationFrame: number | undefined;
	private resizeObserver: ResizeObserver;
	private labelPosition: LabelPosition;
	private labelOffset: number;
	private labelMaxWidth = 0;
	private labelBold: boolean;
	private labelItalic: boolean;
	private labelTheme: LabelThemeConfig;
	private labelSize: number;
	private threeLabelResolution: ThreeLabelResolution;
	private labelDensity: number;
	private cubeFaceOpacity: number;
	private forceLabels: boolean;
	private manualLayout: ManualLayoutConfig;
	private killed = false;
	private readonly zoomLevelListeners = new Set<(level: number) => void>();
	private readonly blockDoubleClick = (event: MouseEvent): void => {
		event.preventDefault();
	};

	static async create(
		options: Cube3DRendererOptions,
	): Promise<Cube3DRenderer | undefined> {
		const three = await loadThree();
		if (options.isStale()) {
			return undefined;
		}
		return new Cube3DRenderer({ ...options, three });
	}

	private constructor(options: Cube3DRendererRuntimeOptions) {
		this.three = options.three;
		this.graph = options.graph;
		this.container = options.container;
		this.palette = options.palette;
		this.manualLayout = options.manualLayout;
		this.labelSize = options.labelSize;
		this.labelBold = options.labelBold;
		this.labelItalic = options.labelItalic;
		this.labelPosition = options.labelPosition;
		this.labelOffset = options.labelOffset;
		this.labelMaxWidth = options.labelMaxWidth ?? 0;
		this.labelTheme = {
			labelLightTextColor: options.labelLightTextColor,
			labelLightBackgroundColor: options.labelLightBackgroundColor,
			labelLightBackgroundOpacity: options.labelLightBackgroundOpacity,
			labelDarkTextColor: options.labelDarkTextColor,
			labelDarkBackgroundColor: options.labelDarkBackgroundColor,
			labelDarkBackgroundOpacity: options.labelDarkBackgroundOpacity,
		};
		this.labelDensity = options.labelDensity;
		this.threeLabelResolution = options.threeLabelResolution;
		this.cubeFaceOpacity = options.cubeFaceOpacity;
		this.cubeSize = normalizeCubeSize(options.cubeSize);
		this.cubeFreeCamera = options.cubeFreeCamera;
		this.forceLabels = options.forceLabels;
		this.scene = new this.three.Scene();
		this.scene.background = new this.three.Color(
			this.palette.background ?? '#202020',
		);
		this.camera = new this.three.PerspectiveCamera(45, 1, 1, 2000);
		this.fitDistance = cubeFitDistance(
			Math.sqrt(3) * this.cubeSize,
			this.camera.fov,
			1,
		);
		this.camera.position.set(0, 0, this.fitDistance);
		this.webgl = new this.three.WebGLRenderer({
			antialias: true,
			alpha: true,
		});
		this.webgl.setPixelRatio(Math.min(window.devicePixelRatio, 2));
		this.webgl.domElement.className = 'meta-graph-cube-canvas';
		this.webgl.domElement.addEventListener(
			'dblclick',
			this.blockDoubleClick,
			{
				capture: true,
			},
		);
		this.container.appendChild(this.webgl.domElement);
		this.raycaster = new this.three.Raycaster();
		this.pointer = new this.three.Vector2();
		this.cubeGroup = new this.three.Group();
		this.edgeGroup = new this.three.Group();
		this.faceEdgeGroup = new this.three.Group();
		this.nodeGroup = new this.three.Group();
		this.labelGroup = new this.three.Group();
		this.faceEdgeGroup.renderOrder = 1;
		this.edgeGroup.renderOrder = 2;
		this.nodeGroup.renderOrder = 3;
		this.labelGroup.renderOrder = 4;
		this.cubeGroup.add(
			this.faceEdgeGroup,
			this.edgeGroup,
			this.nodeGroup,
			this.labelGroup,
		);
		this.scene.add(new this.three.AmbientLight(0xffffff, 1));
		this.scene.add(this.cubeGroup);
		this.resizeObserver = new ResizeObserver(() => this.resize());
		this.resizeObserver.observe(this.container);
		this.buildFaces();
		this.setCubeRotation(-0.4, 0.65, 0);
		this.setGraph(options.graph);
		this.resize();
	}

	get runtimeGraph(): RuntimeGraph {
		return this.graph;
	}

	get element(): HTMLCanvasElement {
		return this.webgl.domElement;
	}

	setGraph(graph: RuntimeGraph): void {
		this.graph = graph;
		if (this.pinnedNodeId && !graph.hasNode(this.pinnedNodeId)) {
			this.pinnedNodeId = undefined;
		}
		this.updateHoveredNeighborhood();
		this.rebuildGraphObjects();
		this.scheduleRender();
	}

	setManualLayout(manualLayout: ManualLayoutConfig): void {
		this.manualLayout = manualLayout;
		this.rebuildGraphObjects();
		this.scheduleRender();
	}

	setPalette(palette: GraphPalette): void {
		this.palette = palette;
		this.scene.background = new this.three.Color(
			this.palette.background ?? '#202020',
		);
		this.buildFaces();
		this.rebuildGraphObjects();
		this.scheduleRender();
	}

	setSelected(nodeId?: string): void {
		this.selectedNodeId = nodeId;
		this.refreshNodeColors();
		this.scheduleRender();
	}

	setSelectedGroup(groupId?: string): void {
		const nextGroupId =
			groupId && isCubeFaceId(groupId) ? groupId : undefined;
		if (this.selectedGroupId === nextGroupId) return;
		this.selectedGroupId = nextGroupId;
		this.buildFaces();
		this.scheduleRender();
	}

	setHoveredGroup(groupId?: string): void {
		const nextGroupId =
			groupId && isCubeFaceId(groupId) ? groupId : undefined;
		if (this.hoveredGroupId === nextGroupId) return;
		this.hoveredGroupId = nextGroupId;
		this.buildFaces();
		this.scheduleRender();
	}

	setHovered(nodeId?: string): void {
		this.hoveredNodeId = nodeId;
		this.updateHoveredNeighborhood();
		this.refreshNodeColors();
		this.scheduleRender();
	}

	setFadeDistance(_fadeDistance: number): void {
		this.scheduleRender();
	}

	setLabelSize(labelSize: number): void {
		this.labelSize = labelSize;
		this.rebuildGraphObjects();
		this.scheduleRender();
	}

	setThreeLabelResolution(resolution: ThreeLabelResolution): void {
		if (resolution === this.threeLabelResolution) return;
		this.threeLabelResolution = resolution;
		this.rebuildGraphObjects();
		this.scheduleRender();
	}

	setLabelBold(labelBold: boolean): void {
		this.labelBold = labelBold;
		this.rebuildGraphObjects();
		this.scheduleRender();
	}

	setLabelItalic(labelItalic: boolean): void {
		this.labelItalic = labelItalic;
		this.rebuildGraphObjects();
		this.scheduleRender();
	}

	setLabelPosition(labelPosition: LabelPosition): void {
		if (this.labelPosition === labelPosition) return;
		this.labelPosition = labelPosition;
		this.updateNodeLabelPositions();
	}

	setLabelMaxWidth(value: number): void {
		this.labelMaxWidth = value;
		this.rebuildGraphObjects();
		this.scheduleRender();
	}

	setLabelOffset(labelOffset: number): void {
		if (this.labelOffset === labelOffset) return;
		this.labelOffset = labelOffset;
		this.updateNodeLabelPositions();
	}

	setLabelTheme(labelTheme: LabelThemeConfig): void {
		this.labelTheme = labelTheme;
		this.rebuildGraphObjects();
		this.scheduleRender();
	}

	setLabelDensity(labelDensity: number): void {
		this.labelDensity = labelDensity;
		this.rebuildGraphObjects();
		this.scheduleRender();
	}

	setCubeFaceOpacity(cubeFaceOpacity: number): void {
		this.cubeFaceOpacity = cubeFaceOpacity;
		this.buildFaces();
		this.scheduleRender();
	}

	setCubeSize(cubeSize: number): void {
		const nextSize = normalizeCubeSize(cubeSize);
		if (nextSize === this.cubeSize) {
			return;
		}
		this.cubeSize = nextSize;
		this.buildFaces();
		this.rebuildGraphObjects();
		this.updateFitDistance();
		this.scheduleRender();
	}

	setCubeFreeCamera(cubeFreeCamera: boolean): void {
		if (cubeFreeCamera === this.cubeFreeCamera) {
			return;
		}
		this.cubeFreeCamera = cubeFreeCamera;
		if (!cubeFreeCamera) {
			this.setTurntableRotation(
				this.cubeGroup.rotation.x,
				this.cubeGroup.rotation.y,
			);
		}
		this.scheduleRender();
	}

	setForceLabels(forceLabels: boolean): void {
		this.forceLabels = forceLabels;
		this.rebuildGraphObjects();
		this.scheduleRender();
	}

	setEnableForceLayout(_enableForceLayout: boolean): void {
		this.scheduleRender();
	}

	togglePinnedHover(nodeId: string): void {
		this.pinnedNodeId = this.pinnedNodeId === nodeId ? undefined : nodeId;
		this.updateHoveredNeighborhood();
		this.refreshNodeColors();
		this.scheduleRender();
	}

	clearPinnedHover(): void {
		if (!this.pinnedNodeId) {
			return;
		}
		this.pinnedNodeId = undefined;
		this.updateHoveredNeighborhood();
		this.refreshNodeColors();
		this.scheduleRender();
	}

	focusNode(nodeId: string): void {
		const node = this.nodeObjects.get(nodeId);
		if (!node) {
			return;
		}
		const target = node.mesh.position.clone().normalize();
		this.setCubeRotation(-target.y * 0.8, target.x * 0.8, 0);
		this.scheduleRender();
	}

	async captureExport(
		scale: number,
		background?: string,
	): Promise<HTMLCanvasElement> {
		const { captureThreeScene } =
			await import('@/graph/renderers/three-export');
		if (this.killed) throw new Error('Graph is not ready');
		const saved = [
			this.selectedNodeId,
			this.hoveredNodeId,
			this.pinnedNodeId,
			this.selectedGroupId,
			this.hoveredGroupId,
		] as const;
		try {
			this.selectedNodeId =
				this.hoveredNodeId =
				this.pinnedNodeId =
					undefined;
			this.selectedGroupId = this.hoveredGroupId = undefined;
			this.updateHoveredNeighborhood();
			this.buildFaces();
			this.refreshNodeColors();
			const { width, height } = this.container.getBoundingClientRect();
			return captureThreeScene(
				this.scene,
				this.camera,
				this.container.ownerDocument,
				width,
				height,
				scale,
				background,
			);
		} finally {
			[
				this.selectedNodeId,
				this.hoveredNodeId,
				this.pinnedNodeId,
				this.selectedGroupId,
				this.hoveredGroupId,
			] = saved;
			this.updateHoveredNeighborhood();
			this.buildFaces();
			this.refreshNodeColors();
		}
	}

	resize(): void {
		const { width, height } = this.container.getBoundingClientRect();
		if (width <= 0 || height <= 0) {
			return;
		}
		this.camera.aspect = width / height;
		this.updateFitDistance();
		this.webgl.setSize(width, height, false);
		this.updateEdgeLineResolutions(width, height);
		this.scheduleRender();
	}

	fit(): void {
		this.cancelZoomAnimation();
		this.updateFitDistance();
		this.camera.position.set(0, 0, this.fitDistance);
		this.cubeGroup.position.set(0, 0, 0);
		this.setCubeRotation(-0.4, 0.65, 0);
		this.scheduleRender();
		this.emitZoomLevel();
	}

	holdCurrentBounds(): void {
		// Sigma-only behavior.
	}

	clearHeldBounds(): void {
		// Sigma-only behavior.
	}

	kill(): void {
		this.killed = true;
		this.zoomLevelListeners.clear();
		this.webgl.domElement.removeEventListener(
			'dblclick',
			this.blockDoubleClick,
			{
				capture: true,
			},
		);
		if (this.animationFrame !== undefined) {
			window.cancelAnimationFrame(this.animationFrame);
			this.animationFrame = undefined;
		}
		if (this.zoomAnimationFrame !== undefined) {
			window.cancelAnimationFrame(this.zoomAnimationFrame);
			this.zoomAnimationFrame = undefined;
		}
		this.resizeObserver.disconnect();
		this.clearObjectGroup(this.edgeGroup);
		this.clearObjectGroup(this.faceEdgeGroup);
		this.clearObjectGroup(this.nodeGroup, true);
		this.clearObjectGroup(this.labelGroup, true);
		this.arrowTextures.forEach((texture) => texture.dispose());
		this.arrowTextures.clear();
		this.webgl.dispose();
		this.webgl.domElement.remove();
	}

	getViewportPosition(event: MouseEvent | PointerEvent): {
		x: number;
		y: number;
	} {
		return readViewportPosition(this.container, event);
	}

	getNodeAtViewportPosition(position: {
		x: number;
		y: number;
	}): string | undefined {
		const intersects = this.raycastNodes(position);
		return (
			this.getObjectNodeId(intersects[0]?.object) ??
			this.getNearestNodeAtViewportPosition(position)
		);
	}

	onNodeBadgeFrame(listener: () => void): () => void {
		return onSceneBadgeFrame(this.scene, listener);
	}

	getNodeBadgeAnchor(nodeId: string) {
		if (this.killed) return undefined;
		const node = this.nodeObjects.get(nodeId);
		if (!node) return undefined;
		return projectSpriteBadge(
			node.mesh,
			this.camera,
			this.container.clientWidth,
			this.container.clientHeight,
		);
	}

	getNodeViewportPosition(
		nodeId: string,
	): { x: number; y: number } | undefined {
		const node = this.nodeObjects.get(nodeId);
		if (!node) {
			return undefined;
		}
		this.updateWorldMatrices();
		const world = node.mesh.getWorldPosition(new this.three.Vector3());
		const projected = world.project(this.camera);
		return projectedToViewport(
			projected,
			this.container.getBoundingClientRect(),
		);
	}

	getGroupAtViewportPosition(position: {
		x: number;
		y: number;
	}): string | undefined {
		return this.getFaceIdAtViewportPosition(position);
	}

	viewportToGraphPosition(
		position: { x: number; y: number },
		groupId?: string,
	): { x: number; y: number } | undefined {
		const faceId =
			groupId && isCubeFaceId(groupId)
				? groupId
				: this.getFaceIdAtViewportPosition(position);
		if (!faceId) {
			return undefined;
		}
		const projected = this.readFacePositionAtViewport(faceId, position);
		return projected && !projected.outsideFace
			? projected.position
			: undefined;
	}

	rotate(deltaX: number, deltaY: number): void {
		if (this.cubeFreeCamera) {
			this.rotateFreeCamera(deltaX, deltaY);
		} else {
			this.setTurntableRotation(
				this.rotationPitch + deltaY * 0.008,
				this.rotationYaw + deltaX * 0.008,
			);
		}
		this.scheduleRender();
	}

	pan(deltaX: number, deltaY: number): void {
		const { width, height } = this.container.getBoundingClientRect();
		if (width <= 0 || height <= 0) {
			return;
		}
		const visibleHeight =
			2 *
			this.camera.position.z *
			Math.tan((this.camera.fov * Math.PI) / 360);
		const visibleWidth = visibleHeight * this.camera.aspect;
		this.cubeGroup.position.x += (deltaX / width) * visibleWidth;
		this.cubeGroup.position.y -= (deltaY / height) * visibleHeight;
		this.scheduleRender();
	}

	zoom(deltaY: number): void {
		this.cancelZoomAnimation();
		this.camera.position.z = clamp(
			this.camera.position.z + deltaY * 0.45,
			this.minCameraDistance(),
			this.maxCameraDistance(),
		);
		this.scheduleRender();
		this.emitZoomLevel();
	}

	zoomBy(factor: number): void {
		this.cancelZoomAnimation();
		const start = this.camera.position.z;
		const target = clamp(
			this.camera.position.z / factor,
			this.minCameraDistance(),
			this.maxCameraDistance(),
		);
		const startedAt = performance.now();
		const animate = (now: number): void => {
			const progress = Math.min(1, (now - startedAt) / 180);
			const eased = 1 - (1 - progress) ** 3;
			this.camera.position.z = start + (target - start) * eased;
			this.scheduleRender();
			this.emitZoomLevel();
			if (progress < 1) {
				this.zoomAnimationFrame = window.requestAnimationFrame(animate);
			} else {
				this.zoomAnimationFrame = undefined;
			}
		};
		this.zoomAnimationFrame = window.requestAnimationFrame(animate);
	}

	getZoomLevel(): number {
		return (this.fitDistance / this.camera.position.z) * 100;
	}

	setZoomLevel(level: number): void {
		this.cancelZoomAnimation();
		this.camera.position.z = clamp(
			(this.fitDistance * 100) / level,
			this.minCameraDistance(),
			this.maxCameraDistance(),
		);
		this.scheduleRender();
		this.emitZoomLevel();
	}

	private cancelZoomAnimation(): void {
		if (this.zoomAnimationFrame === undefined) return;
		window.cancelAnimationFrame(this.zoomAnimationFrame);
		this.zoomAnimationFrame = undefined;
	}

	onZoomLevelChange(listener: (level: number) => void): () => void {
		this.zoomLevelListeners.add(listener);
		return () => this.zoomLevelListeners.delete(listener);
	}

	dragNodeToViewport(
		nodeId: string,
		position: { x: number; y: number },
	): { x: number; y: number } | undefined {
		const node = this.nodeObjects.get(nodeId);
		if (!node) {
			return undefined;
		}
		const projected = this.readFacePositionAtViewport(
			node.faceId,
			position,
		);
		if (!projected) {
			return undefined;
		}
		if (projected.outsideFace) {
			return this.getCurrentNodePlacement(nodeId);
		}
		const { x, y } = projected.position;
		const face = this.getFace(node.faceId);
		this.manualLayout = {
			...this.manualLayout,
			nodes: {
				...this.manualLayout.nodes,
				[nodeId]: { x, y, groupId: node.faceId },
			},
		};
		this.graph.mergeNodeAttributes(nodeId, { x, y, fixed: true });
		node.mesh.position.copy(this.localPosition(face, x, y, 8));
		node.x = x;
		node.y = y;
		this.positionNodeLabel(node, face);
		this.rebuildEdges();
		this.scheduleRender();
		return { x, y };
	}

	getNodeManualPlacement(
		nodeId: string,
	): { x: number; y: number; groupId?: string } | undefined {
		return this.manualLayout.nodes[nodeId];
	}

	private getCurrentNodePlacement(
		nodeId: string,
	): { x: number; y: number } | undefined {
		const manual = this.manualLayout.nodes[nodeId];
		if (manual) {
			return { x: manual.x, y: manual.y };
		}
		const attributes = this.graph.getNodeAttributes(nodeId);
		return attributes ? { x: attributes.x, y: attributes.y } : undefined;
	}

	getNodeFace(nodeId: string): string | undefined {
		return this.nodeObjects.get(nodeId)?.faceId;
	}

	scheduleConnectionMove(
		update: (event: PointerEvent) => void,
		event: PointerEvent,
	): void {
		update(event);
	}

	clearScheduledConnectionMove(): void {
		// Connection move is synchronous for cube.
	}

	private buildFaces(): void {
		for (const mesh of this.faceMeshes.values()) {
			this.cubeGroup.remove(mesh);
			this.disposeObject(mesh);
		}
		this.clearObjectGroup(this.faceEdgeGroup);
		this.faceMeshes.clear();
		for (const face of this.getFaces()) {
			const group = this.manualLayout.groups.find(
				(item) => item.id === face.id,
			);
			const geometry = new this.three.PlaneGeometry(
				this.cubeSize * 2,
				this.cubeSize * 2,
			);
			const selected = face.id === this.selectedGroupId;
			const hovered = face.id === this.hoveredGroupId;
			const faceOpacity = selected
				? Math.min(1, this.cubeFaceOpacity + 0.12)
				: hovered
					? Math.min(1, this.cubeFaceOpacity + 0.06)
					: this.cubeFaceOpacity;
			const material = new this.three.MeshBasicMaterial({
				color: group?.color ?? RUBIK_FACE_COLORS[face.id],
				opacity: faceOpacity,
				transparent: faceOpacity < 1,
				depthWrite: false,
				depthTest: true,
			});
			const mesh = new this.three.Mesh(geometry, material);
			mesh.position.copy(
				face.normal.clone().multiplyScalar(this.cubeSize),
			);
			mesh.lookAt(face.normal.clone().multiplyScalar(this.cubeSize * 2));
			mesh.renderOrder = 0;
			mesh.userData.faceId = face.id;
			this.faceMeshes.set(face.id, mesh);
			this.cubeGroup.add(mesh);
			const edge = new this.three.Line(
				this.createFaceBorderGeometry(),
				new this.three.LineBasicMaterial({
					color:
						selected || hovered
							? this.palette.selected
							: this.palette.edge,
					transparent: true,
					opacity: selected ? 1 : hovered ? 0.95 : 0.9,
					linewidth: 3,
				}),
			);
			edge.position.copy(
				face.normal.clone().multiplyScalar(this.cubeSize + 1),
			);
			edge.rotation.copy(mesh.rotation);
			edge.renderOrder = 1;
			this.faceEdgeGroup.add(edge);
		}
	}

	private createFaceBorderGeometry(): Three.BufferGeometry {
		const half = this.cubeSize;
		return new this.three.BufferGeometry().setFromPoints([
			new this.three.Vector3(-half, -half, 0),
			new this.three.Vector3(half, -half, 0),
			new this.three.Vector3(half, half, 0),
			new this.three.Vector3(-half, half, 0),
			new this.three.Vector3(-half, -half, 0),
		]);
	}

	private rebuildGraphObjects(): void {
		this.clearObjectGroup(this.nodeGroup, true);
		this.clearObjectGroup(this.labelGroup, true);
		this.nodeObjects.clear();
		const displayPositions = resolveCubeDisplayPositions(
			this.graph,
			this.manualLayout,
		);
		for (const nodeId of this.graph.nodes()) {
			const attributes = this.graph.getNodeAttributes(nodeId);
			if (attributes.isBend || attributes.hidden) {
				continue;
			}
			const display = displayPositions.get(nodeId);
			const faceId = display?.faceId ?? this.getFaceIdForNode(nodeId);
			const face = this.getFace(faceId);
			const position = display ??
				this.manualLayout.nodes[nodeId] ?? {
					x: attributes.x,
					y: attributes.y,
				};
			const nodeSize = Math.max(5, attributes.size * 1.25);
			const mesh = createCubeNodeSprite(
				this.three,
				this.container.ownerDocument,
				attributes.color,
				nodeSize,
				attributes.type ?? 'circle',
				attributes.opacity ?? 1,
			);
			mesh.position.copy(
				this.localPosition(face, position.x, position.y, 8),
			);
			mesh.renderOrder = 3;
			mesh.userData.nodeId = nodeId;
			this.nodeGroup.add(mesh);
			const label = shouldShowCubeLabel(
				attributes,
				this.labelDensity,
				this.forceLabels,
			)
				? this.createLabelSprite(
						attributes.label,
						this.labelSize,
						attributes.isPrimary ? 1.1 : 1,
						this.hoveredNeighborhood.has(nodeId) ||
							nodeId === this.hoveredNodeId ||
							nodeId === this.pinnedNodeId,
					)
				: undefined;
			const node = {
				x: position.x,
				y: position.y,
				fullLabel:
					this.hoveredNeighborhood.has(nodeId) ||
					nodeId === this.hoveredNodeId ||
					nodeId === this.pinnedNodeId,
				id: nodeId,
				faceId,
				color: attributes.color,
				opacity: attributes.opacity ?? 1,
				mesh,
				label,
			};
			if (label) {
				this.positionNodeLabel(node, face);
				label.renderOrder = 4;
				this.labelGroup.add(label);
			}
			this.nodeObjects.set(nodeId, node);
		}
		this.rebuildEdges();
		this.refreshNodeColors();
	}

	private rebuildEdges(): void {
		this.clearObjectGroup(this.edgeGroup);
		this.edgeLineMaterials.clear();
		for (const edgeId of this.graph.edges()) {
			const attributes = this.graph.getEdgeAttributes(edgeId);
			if (attributes.hidden) {
				continue;
			}
			const source = this.nodeObjects.get(this.graph.source(edgeId));
			const target = this.nodeObjects.get(this.graph.target(edgeId));
			if (!source || !target) {
				continue;
			}
			const [start, end] = this.getParallelEdgeEndpoints(
				source.mesh.position,
				target.mesh.position,
				attributes,
			);
			const line = this.createEdgeLine(start, end, attributes);
			if (line) {
				this.edgeGroup.add(line);
			}
			if (this.graph.isDirected(edgeId)) {
				this.addArrow(start, end, attributes);
			}
			if (this.shouldShowLinkLabel(attributes)) {
				const label = this.createLabelSprite(
					attributes.label,
					Math.max(10, this.labelSize - 2),
					0.86,
				);
				label.position.copy(start.clone().add(end).multiplyScalar(0.5));
				label.renderOrder = 4;
				this.edgeGroup.add(label);
			}
		}
	}

	private getParallelEdgeEndpoints(
		start: Three.Vector3,
		end: Three.Vector3,
		attributes: RuntimeEdgeAttributes,
	): [Three.Vector3, Three.Vector3] {
		const lane = getCanonicalParallelLane(attributes);
		if (Math.abs(lane) < 0.001 || attributes.logicalEdgeId) {
			return [start, end];
		}
		const direction = end.clone().sub(start);
		const length = direction.length();
		if (length < 0.001) {
			return [start, end];
		}
		const reference =
			Math.abs(direction.y) < length * 0.9
				? new this.three.Vector3(0, 1, 0)
				: new this.three.Vector3(1, 0, 0);
		const normal = direction.cross(reference).normalize();
		const gap = Math.min(length * 0.2, 12);
		const shift = normal.multiplyScalar(lane * gap);
		return [start.clone().add(shift), end.clone().add(shift)];
	}

	private createEdgeLine(
		start: Three.Vector3,
		end: Three.Vector3,
		attributes: RuntimeEdgeAttributes,
	): InstanceType<ThreeModule['Line2']> | undefined {
		const direction = end.clone().sub(start);
		const length = Math.sqrt(direction.lengthSq());
		if (length === 0) {
			return undefined;
		}
		const geometry = new this.three.LineGeometry();
		geometry.setPositions([start.x, start.y, start.z, end.x, end.y, end.z]);
		const material = new this.three.LineMaterial({
			color: attributes.color,
			linewidth: getCubeLinkWidth(attributes.size),
			dashed: attributes.lineStyle !== 'solid',
			dashSize:
				attributes.lineStyle === 'dotted'
					? 2
					: attributes.lineStyle === 'dash-dot'
						? 10
						: 10,
			gapSize:
				attributes.lineStyle === 'dotted'
					? 5
					: attributes.lineStyle === 'dash-dot'
						? 7
						: 7,
			transparent: true,
			opacity: attributes.opacity ?? 1,
			depthWrite: false,
		});
		this.updateEdgeLineResolution(material);
		this.edgeLineMaterials.add(material);
		const line = new this.three.Line2(geometry, material);
		line.computeLineDistances();
		line.renderOrder = 2;
		return line;
	}

	private updateEdgeLineResolutions(width: number, height: number): void {
		for (const material of this.edgeLineMaterials) {
			material.resolution.set(width, height);
		}
	}

	private updateEdgeLineResolution(
		material: InstanceType<ThreeModule['LineMaterial']>,
	): void {
		const { width, height } = this.container.getBoundingClientRect();
		material.resolution.set(Math.max(1, width), Math.max(1, height));
	}

	private addArrow(
		start: Three.Vector3,
		end: Three.Vector3,
		attributes: RuntimeEdgeAttributes,
	): void {
		const direction = end.clone().sub(start);
		if (direction.lengthSq() === 0) {
			return;
		}
		const normalized = direction.normalize();
		const size =
			getCubeArrowSize(attributes.size) * (attributes.arrowSize ?? 1);
		const material = new this.three.SpriteMaterial({
			map: this.getArrowTexture(attributes.color, attributes.arrowStyle),
			transparent: true,
			opacity: (attributes.opacity ?? 1) * 0.88,
			depthWrite: false,
			depthTest: false,
		});
		const arrow = new this.three.Sprite(material);
		arrow.position.copy(
			end
				.clone()
				.add(normalized.clone().multiplyScalar(-(16 + size * 0.35))),
		);
		arrow.scale.set(size, size, 1);
		arrow.userData.arrowStart = start.clone();
		arrow.userData.arrowEnd = end.clone();
		arrow.renderOrder = 2;
		this.edgeGroup.add(arrow);
	}

	private getArrowTexture(
		color: string,
		arrowStyle: LinkArrowStyle = 'filled',
	): Three.CanvasTexture {
		const key = `${color}:${arrowStyle}`;
		const cached = this.arrowTextures.get(key);
		if (cached) {
			return cached;
		}
		const texture = createCubeArrowTexture(
			this.three,
			this.container.ownerDocument,
			color,
			arrowStyle,
		);
		this.arrowTextures.set(key, texture);
		return texture;
	}

	private refreshNodeColors(): void {
		for (const [nodeId, node] of this.nodeObjects.entries()) {
			node.mesh.material.color.set(
				nodeId === this.selectedNodeId
					? this.palette.selected
					: node.color,
			);
			this.setObjectOpacity(
				node.mesh,
				clampOpacity(node.opacity) *
					this.getNodeOpacity(nodeId) *
					this.getFaceVisibilityOpacity(
						node.faceId,
						node.mesh.position,
					),
			);
			if (node.label) {
				this.setObjectOpacity(
					node.label,
					clampOpacity(node.opacity) *
						this.getNodeOpacity(nodeId) *
						this.getFaceVisibilityOpacity(
							node.faceId,
							node.label.position,
						),
				);
			}
		}
	}

	private getNodeOpacity(nodeId: string): number {
		if (this.graph.getAttribute('traceActive')) return 0.96;
		const activeHoverNodeId = this.pinnedNodeId ?? this.hoveredNodeId;
		if (!activeHoverNodeId) {
			return 0.96;
		}
		if (
			nodeId === activeHoverNodeId ||
			this.hoveredNeighborhood.has(nodeId)
		) {
			return 1;
		}
		return 0.2;
	}

	private updateHoveredNeighborhood(): void {
		const focusNodeId = this.pinnedNodeId ?? this.hoveredNodeId;
		this.hoveredNeighborhood = focusNodeId
			? immediateNeighborhood(this.graph, focusNodeId)
			: new Set();
		if (this.labelMaxWidth <= 0) return;
		for (const node of this.nodeObjects.values()) {
			const full =
				node.id === this.hoveredNodeId ||
				node.id === this.pinnedNodeId ||
				this.hoveredNeighborhood.has(node.id);
			if (
				!node.label ||
				full === node.fullLabel ||
				!this.graph.hasNode(node.id)
			)
				continue;
			const attributes = this.graph.getNodeAttributes(node.id);
			const next = this.createLabelSprite(
				attributes.label,
				this.labelSize,
				attributes.isPrimary ? 1.1 : 1,
				full,
			);
			node.label.material.map?.dispose();
			node.label.material.map = next.material.map;
			node.label.material.needsUpdate = true;
			node.label.scale.copy(next.scale);
			next.material.dispose();
			node.fullLabel = full;
		}
	}

	private localPosition(
		face: CubeFace,
		x: number,
		y: number,
		offset = 6,
	): Three.Vector3 {
		return getCubeLocalPosition(face, this.cubeSize, x, y, offset);
	}

	private updateNodeLabelPositions(): void {
		const faces = this.getFaces();
		for (const node of this.nodeObjects.values()) {
			if (node.label)
				this.positionNodeLabel(node, getCubeFace(faces, node.faceId));
		}
		this.scheduleRender();
	}

	private positionNodeLabel(node: CubeNodeObject, face: CubeFace): void {
		node.label?.position.copy(
			this.localLabelPosition(
				face,
				node.x,
				node.y,
				node.mesh.scale.x * 0.5,
			),
		);
	}

	private localLabelPosition(
		face: CubeFace,
		x: number,
		y: number,
		nodeRadius: number,
	): Three.Vector3 {
		if (this.labelPosition === 'auto' || this.labelPosition === 'top') {
			return getCubeLocalLabelPosition(
				face,
				this.cubeSize,
				x,
				y,
				nodeRadius,
				this.labelSize * this.labelOffset,
			);
		}
		const base = this.localPosition(face, x, y, 9);
		const offset = nodeRadius + this.labelSize * this.labelOffset;
		if (this.labelPosition === 'center') {
			return base;
		}
		if (this.labelPosition === 'left') {
			return base.add(face.u.clone().multiplyScalar(-offset));
		}
		if (this.labelPosition === 'right') {
			return base.add(face.u.clone().multiplyScalar(offset));
		}
		return base.add(face.v.clone().multiplyScalar(-offset));
	}

	private createLabelSprite(
		text: string,
		size: number,
		scale: number,
		fullName = false,
	): Three.Sprite {
		const fontSize = Math.max(10, size);
		const labelStyle = resolveThreeLabelStyle(
			this.palette,
			this.labelTheme,
		);
		return createThreeTextSprite(this.three, {
			text,
			maxWidth: fullName ? 0 : this.labelMaxWidth,
			fontSize,
			textColor: labelStyle.textColor,
			backgroundColor: labelStyle.backgroundColor,
			ownerDocument: this.container.ownerDocument,
			fontWeight: this.labelBold ? 'bold' : 'normal',
			fontStyle: this.labelItalic ? 'italic' : 'normal',
			pixelRatio: resolveThreeLabelPixelRatio(
				this.threeLabelResolution,
				this.container.ownerDocument.defaultView?.devicePixelRatio ?? 1,
			),
			scale,
			scaleMultiplier: 0.28,
		});
	}

	private shouldShowLinkLabel(attributes: RuntimeEdgeAttributes): boolean {
		return (
			Boolean(attributes.label) &&
			attributes.forceLabel &&
			!attributes.hidden
		);
	}

	private getFaceVisibilityOpacity(
		faceId: CubeFaceId,
		localPosition: Three.Vector3,
	): number {
		const face = this.getFace(faceId);
		this.updateWorldMatrices();
		return readFaceVisibilityOpacity(
			face,
			localPosition,
			this.cubeGroup,
			this.camera,
		);
	}

	private setObjectOpacity(object: Three.Object3D, opacity: number): void {
		const material = (object as Three.Mesh).material;
		if (Array.isArray(material)) {
			for (const item of material) {
				item.opacity = opacity;
				item.transparent = true;
			}
			return;
		}
		if (material) {
			material.opacity = opacity;
			material.transparent = true;
		}
	}

	private updateFitDistance(): void {
		const size = this.cubeSize;
		// Face borders sit one unit outside the cube. Include billboard
		// extents too, especially large nodes at the corners of small cubes.
		let radius = Math.hypot(size + 1, size, size);
		for (const { mesh } of this.nodeObjects.values()) {
			const { x, y, z } = mesh.position;
			radius = Math.max(radius, Math.hypot(x, y, z) + mesh.scale.x / 2);
		}
		const distance = cubeFitDistance(
			radius,
			this.camera.fov,
			this.camera.aspect,
		);
		if (distance !== this.fitDistance) {
			this.cancelZoomAnimation();
			const zoom = this.getZoomLevel();
			this.fitDistance = distance;
			this.camera.position.z = clamp(
				(distance * 100) / zoom,
				this.minCameraDistance(),
				this.maxCameraDistance(),
			);
			if (Math.abs(this.getZoomLevel() - zoom) > 0.001)
				this.emitZoomLevel();
		}
		this.camera.far = Math.max(2000, this.maxCameraDistance() + radius + 1);
		this.camera.updateProjectionMatrix();
	}

	private minCameraDistance(): number {
		return this.cubeSize * 1.45;
	}

	private maxCameraDistance(): number {
		return this.fitDistance * 2;
	}

	private rotateFreeCamera(deltaX: number, deltaY: number): void {
		const speed = 0.008;
		const cameraDirection = new this.three.Vector3();
		this.camera.getWorldDirection(cameraDirection);
		const cameraUp = this.camera.up.clone().normalize();
		const cameraRight = new this.three.Vector3()
			.crossVectors(cameraDirection, cameraUp)
			.normalize();
		const yaw = new this.three.Quaternion().setFromAxisAngle(
			cameraUp,
			deltaX * speed,
		);
		const pitch = new this.three.Quaternion().setFromAxisAngle(
			cameraRight,
			deltaY * speed,
		);
		this.cubeGroup.quaternion
			.premultiply(yaw)
			.premultiply(pitch)
			.normalize();
		this.rotationPitch = this.cubeGroup.rotation.x;
		this.rotationYaw = this.cubeGroup.rotation.y;
	}

	private setCubeRotation(pitch: number, yaw: number, roll: number): void {
		this.rotationPitch = pitch;
		this.rotationYaw = yaw;
		this.cubeGroup.rotation.set(pitch, yaw, roll);
	}

	private setTurntableRotation(pitch: number, yaw: number): void {
		this.rotationPitch = clamp(
			pitch,
			-MAX_TURNTABLE_PITCH,
			MAX_TURNTABLE_PITCH,
		);
		this.rotationYaw = yaw;
		this.cubeGroup.rotation.set(this.rotationPitch, this.rotationYaw, 0);
	}

	private getFaceIdForNode(nodeId: string): CubeFaceId {
		const placement = this.manualLayout.nodes[nodeId];
		return getCubeFaceIdForNode(nodeId, placement?.groupId);
	}

	private getFaces(): CubeFace[] {
		return createCubeFaces(this.three);
	}

	private getFace(faceId: CubeFaceId): CubeFace {
		return getCubeFace(this.getFaces(), faceId);
	}

	private getFaceIdAtViewportPosition(position: {
		x: number;
		y: number;
	}): CubeFaceId | undefined {
		this.updateWorldMatrices();
		this.createRay(position);
		const object = this.raycaster.intersectObjects([
			...this.faceMeshes.values(),
		])[0]?.object;
		const faceId: unknown = object?.userData?.faceId;
		return typeof faceId === 'string' && isCubeFaceId(faceId)
			? faceId
			: undefined;
	}

	private readFacePositionAtViewport(
		faceId: CubeFaceId,
		position: { x: number; y: number },
	):
		| { position: { x: number; y: number }; outsideFace: boolean }
		| undefined {
		const face = this.getFace(faceId);
		this.updateWorldMatrices();
		const ray = this.createRay(position);
		const planePoint = face.normal.clone().multiplyScalar(this.cubeSize);
		const worldPoint = this.cubeGroup.localToWorld(planePoint.clone());
		const worldNormal = face.normal
			.clone()
			.transformDirection(this.cubeGroup.matrixWorld);
		const plane = new this.three.Plane().setFromNormalAndCoplanarPoint(
			worldNormal,
			worldPoint,
		);
		const hit = ray.intersectPlane(plane, new this.three.Vector3());
		if (!hit) {
			return undefined;
		}
		const local = this.cubeGroup.worldToLocal(hit.clone());
		const range = this.cubeSize * CUBE_FACE_POSITION_SCALE;
		const rawX = local.dot(face.u) / range;
		const rawY = local.dot(face.v) / range;
		return {
			position: {
				x: clamp(
					rawX,
					-CUBE_FACE_COORDINATE_LIMIT,
					CUBE_FACE_COORDINATE_LIMIT,
				),
				y: clamp(
					rawY,
					-CUBE_FACE_COORDINATE_LIMIT,
					CUBE_FACE_COORDINATE_LIMIT,
				),
			},
			outsideFace:
				Math.abs(rawX) > CUBE_FACE_POINTER_LIMIT ||
				Math.abs(rawY) > CUBE_FACE_POINTER_LIMIT,
		};
	}

	private raycastNodes(position: { x: number; y: number }) {
		this.updateWorldMatrices();
		this.createRay(position);
		return this.raycaster.intersectObjects(
			[...this.nodeObjects.values()].map((node) => node.mesh),
		);
	}

	private getObjectNodeId(
		object: Three.Object3D | undefined,
	): string | undefined {
		const userData = object?.userData as { nodeId?: unknown } | undefined;
		return typeof userData?.nodeId === 'string'
			? userData.nodeId
			: undefined;
	}

	private getNearestNodeAtViewportPosition(position: {
		x: number;
		y: number;
	}): string | undefined {
		const nodes = [...this.nodeObjects.entries()].flatMap(
			([nodeId, node]) => {
				const screen = this.getNodeViewportPosition(nodeId);
				return screen
					? [
							{
								id: nodeId,
								x: screen.x,
								y: screen.y,
								size: node.mesh.scale.x * 0.6,
							},
						]
					: [];
			},
		);
		return findClosestScreenNode(
			nodes,
			position,
			(node) => Math.max(16, node.size) + 10,
		);
	}

	private createRay(position: {
		x: number;
		y: number;
	}): Three.Raycaster['ray'] {
		const { width, height } = this.container.getBoundingClientRect();
		if (width <= 0 || height <= 0) {
			return this.raycaster.ray;
		}
		this.pointer.x = (position.x / width) * 2 - 1;
		this.pointer.y = -(position.y / height) * 2 + 1;
		this.raycaster.setFromCamera(this.pointer, this.camera);
		return this.raycaster.ray;
	}

	private updateWorldMatrices(): void {
		this.camera.updateMatrixWorld(true);
		this.cubeGroup.updateMatrixWorld(true);
	}

	private scheduleRender(): void {
		if (this.killed || this.animationFrame !== undefined) {
			return;
		}
		this.animationFrame = window.requestAnimationFrame(() => {
			this.animationFrame = undefined;
			this.updateArrowSprites();
			this.refreshNodeColors();
			this.webgl.render(this.scene, this.camera);
		});
	}

	private emitZoomLevel(): void {
		const level = this.getZoomLevel();
		this.zoomLevelListeners.forEach((listener) => listener(level));
	}

	private updateArrowSprites(): void {
		this.updateWorldMatrices();
		for (const object of this.edgeGroup.children) {
			if (!(object instanceof this.three.Sprite)) {
				continue;
			}
			const arrowData = object.userData as {
				arrowStart?: unknown;
				arrowEnd?: unknown;
			};
			const start = arrowData.arrowStart;
			const end = arrowData.arrowEnd;
			if (
				!(start instanceof this.three.Vector3) ||
				!(end instanceof this.three.Vector3)
			) {
				continue;
			}
			const startScreen = this.localToViewport(start);
			const endScreen = this.localToViewport(end);
			const material = object.material;
			material.rotation = -Math.atan2(
				endScreen.y - startScreen.y,
				endScreen.x - startScreen.x,
			);
		}
	}

	private localToViewport(position: Three.Vector3): { x: number; y: number } {
		const projected = this.cubeGroup
			.localToWorld(position.clone())
			.project(this.camera);
		return projectedToViewport(
			projected,
			this.container.getBoundingClientRect(),
		);
	}

	private clearObjectGroup(
		group: Three.Group,
		disposeTextures = false,
	): void {
		for (const object of [...group.children]) {
			group.remove(object);
			this.disposeObject(object, disposeTextures);
		}
	}

	private disposeObject(
		object: Three.Object3D,
		disposeTextures = false,
	): void {
		const mesh = object as Three.Mesh;
		const line = object as Three.Line;
		const geometry = mesh.geometry ?? line.geometry;
		geometry?.dispose();
		const material = mesh.material ?? line.material;
		const disposeMaterial = (item: Three.Material): void => {
			if (disposeTextures) {
				(
					item as Three.Material & { map?: Three.Texture }
				).map?.dispose();
			}
			item.dispose();
		};
		if (Array.isArray(material)) {
			material.forEach(disposeMaterial);
		} else {
			if (material) disposeMaterial(material);
		}
	}
}

async function loadThree(): Promise<ThreeModule> {
	const [module, line2Module, lineGeometryModule, lineMaterialModule] =
		await Promise.all([
			import('three'),
			import('three/examples/jsm/lines/Line2.js'),
			import('three/examples/jsm/lines/LineGeometry.js'),
			import('three/examples/jsm/lines/LineMaterial.js'),
		]);
	return {
		...module,
		Line2: line2Module.Line2,
		LineGeometry: lineGeometryModule.LineGeometry,
		LineMaterial: lineMaterialModule.LineMaterial,
	};
}

function normalizeCubeSize(value: number): number {
	return clamp(value, 120, 320);
}

function clampOpacity(value: number): number {
	return Math.max(0, Math.min(1, value));
}

const MAX_TURNTABLE_PITCH = (80 * Math.PI) / 180;

function getCubeLinkWidth(size: number): number {
	return Math.max(1.5, size * 2.2);
}

function getCubeArrowSize(size: number): number {
	return Math.max(8, size * 4);
}
