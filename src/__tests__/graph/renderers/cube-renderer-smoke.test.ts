import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GraphPalette } from '@/graph/styles/graph-styles';
import { Cube3DRenderer } from '@/graph/renderers/cube-3d/cube-3d-renderer';
import type { RuntimeGraph } from '@/graph/model/graphology-adapter';

class Vector3 {
	x: number;
	y: number;
	z: number;

	constructor(x = 0, y = 0, z = 0) {
		this.x = x;
		this.y = y;
		this.z = z;
	}

	set(x: number, y: number, z: number): this {
		this.x = x;
		this.y = y;
		this.z = z;
		return this;
	}

	clone(): Vector3 {
		return new Vector3(this.x, this.y, this.z);
	}

	copy(other: Vector3): this {
		this.x = other.x;
		this.y = other.y;
		this.z = other.z;
		return this;
	}

	add(other: Vector3): this {
		this.x += other.x;
		this.y += other.y;
		this.z += other.z;
		return this;
	}

	sub(other: Vector3): this {
		this.x -= other.x;
		this.y -= other.y;
		this.z -= other.z;
		return this;
	}

	multiplyScalar(value: number): this {
		this.x *= value;
		this.y *= value;
		this.z *= value;
		return this;
	}

	normalize(): this {
		const length = Math.sqrt(this.lengthSq()) || 1;
		this.x /= length;
		this.y /= length;
		this.z /= length;
		return this;
	}

	lengthSq(): number {
		return this.x * this.x + this.y * this.y + this.z * this.z;
	}

	dot(other: Vector3): number {
		return this.x * other.x + this.y * other.y + this.z * other.z;
	}

	project(): this {
		return this;
	}

	transformDirection(): this {
		return this;
	}
}

class Vector2 {
	x = 0;
	y = 0;
}

class Quaternion {
	setFromUnitVectors(): this {
		return this;
	}

	normalize(): this {
		return this;
	}

	premultiply(): this {
		return this;
	}
}

class Object3D {
	children: Object3D[] = [];
	position = new Vector3();
	quaternion = new Quaternion();
	rotation = { set: vi.fn(), copy: vi.fn() };
	scale = {
		x: 1,
		y: 1,
		z: 1,
		set: vi.fn((x: number, y: number, z: number) => {
			this.scale.x = x;
			this.scale.y = y;
			this.scale.z = z;
		}),
	};
	renderOrder = 0;
	userData: Record<string, unknown> = {};

	add(...objects: Object3D[]): void {
		this.children.push(...objects);
	}

	remove(object: Object3D): void {
		this.children = this.children.filter((item) => item !== object);
	}

	localToWorld(position: Vector3): Vector3 {
		return position;
	}

	worldToLocal(position: Vector3): Vector3 {
		return position;
	}

	updateMatrixWorld(): void {}
}

class Group extends Object3D {}

class Scene extends Object3D {
	background: unknown;
}

class PerspectiveCamera extends Object3D {
	aspect = 1;
	fov: number;

	constructor(fov = 45) {
		super();
		this.fov = fov;
	}

	updateProjectionMatrix(): void {}
}

class BufferGeometry {
	setFromPoints(): this {
		return this;
	}

	dispose(): void {}
}

class Material {
	opacity = 1;
	transparent = false;
	rotation = 0;

	dispose(): void {}
}

class MeshBasicMaterial extends Material {
	constructor(_options?: unknown) {
		super();
	}
}

const frameColors: string[] = [];
const labelCorner = vi.fn();
const labelText = vi.fn();
const labelScale = vi.fn();
class LineBasicMaterial extends Material {
	constructor(options: { color: string }) {
		super();
		frameColors.push(options.color);
	}
}

const canvasTextures: CanvasTexture[] = [];

class SpriteMaterial extends Material {
	color: Color;
	map: CanvasTexture | undefined;

	constructor(options?: { color?: string; map?: CanvasTexture }) {
		super();
		this.color = new Color(options?.color ?? '#ffffff');
		this.map = options?.map;
	}
}

class Mesh extends Object3D {
	geometry: BufferGeometry;
	material: Material;

	constructor(geometry = new BufferGeometry(), material = new Material()) {
		super();
		this.geometry = geometry;
		this.material = material;
	}

	lookAt(): void {}
}

class Line extends Object3D {
	geometry: BufferGeometry;
	material: Material;

	constructor(geometry = new BufferGeometry(), material = new Material()) {
		super();
		this.geometry = geometry;
		this.material = material;
	}
}

class Sprite extends Object3D {
	material: Material;

	constructor(material = new Material()) {
		super();
		this.material = material;
	}
}

class CanvasTexture {
	needsUpdate = false;
	readonly dispose = vi.fn();

	constructor(_canvas: unknown) {
		canvasTextures.push(this);
	}
}

class Plane {
	setFromNormalAndCoplanarPoint(): this {
		return this;
	}

	intersectPlane(_plane: Plane, target: Vector3): Vector3 {
		return target;
	}
}

class PlaneGeometry extends BufferGeometry {
	constructor(_width: number, _height: number) {
		super();
	}
}

class Raycaster {
	ray = new Plane();

	setFromCamera(): void {}
	intersectObjects(): unknown[] {
		return [];
	}
}

class WebGLRenderer {
	domElement = {
		className: '',
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
		remove: vi.fn(),
	};

	constructor(_options?: unknown) {}
	setPixelRatio(): void {}
	setSize(): void {}
	render(): void {}
	dispose(): void {}
}

class Color {
	constructor(public value: string) {}

	set(value: string): this {
		this.value = value;
		return this;
	}
}

class AmbientLight {
	constructor(_color: number, _intensity: number) {}
}

vi.mock('three', () => ({
	AmbientLight,
	BufferGeometry,
	CanvasTexture,
	Color,
	DoubleSide: 'DoubleSide',
	Group,
	Line,
	LineBasicMaterial,
	Mesh,
	MeshBasicMaterial,
	PerspectiveCamera,
	Plane,
	PlaneGeometry,
	Raycaster,
	Scene,
	Sprite,
	SpriteMaterial,
	Quaternion,
	Vector2,
	Vector3,
	WebGLRenderer,
}));

class LineGeometry extends BufferGeometry {
	setPositions(_positions: number[]): this {
		return this;
	}
}

class LineMaterial extends Material {
	resolution = { set: vi.fn() };

	constructor(_options?: unknown) {
		super();
	}
}

class Line2 extends Object3D {
	geometry: LineGeometry;
	material: LineMaterial;

	constructor(geometry = new LineGeometry(), material = new LineMaterial()) {
		super();
		this.geometry = geometry;
		this.material = material;
	}

	computeLineDistances(): void {}
}

vi.mock('three/examples/jsm/lines/Line2.js', () => ({ Line2 }));
vi.mock('three/examples/jsm/lines/LineGeometry.js', () => ({ LineGeometry }));
vi.mock('three/examples/jsm/lines/LineMaterial.js', () => ({ LineMaterial }));

const palette: GraphPalette = {
	background: '#202020',
	node: '#ffffff',
	edge: '#999999',
	label: '#eeeeee',
	labelBackground: '#111111',
	mutedNode: '#666666',
	mutedEdge: '#555555',
	selected: '#ff0000',
};

function createContainer(): HTMLElement {
	const ownerDocument = {
		createElement: (tag: string) => {
			if (tag === 'canvas') {
				return {
					width: 0,
					height: 0,
					style: {},
					getContext: () => ({
						clearRect: vi.fn(),
						fillStyle: '',
						beginPath: vi.fn(),
						arc: vi.fn(),
						fill: vi.fn(),
						moveTo: vi.fn(),
						lineTo: vi.fn(),
						quadraticCurveTo: labelCorner,
						closePath: vi.fn(),
						font: '',
						measureText: (text: string) => ({
							width: text.length * 6,
						}),
						scale: labelScale,
						textBaseline: '',
						fillRect: vi.fn(),
						fillText: labelText,
					}),
				};
			}
			return {};
		},
	};
	return {
		ownerDocument,
		appendChild: vi.fn(),
		getBoundingClientRect: () => ({
			width: 640,
			height: 480,
			left: 0,
			top: 0,
		}),
	} as unknown as HTMLElement;
}

function createGraph(nodeIds: string[]): RuntimeGraph {
	const nodeAttributes = new Map(
		nodeIds.map((id, index) => [
			id,
			{
				x: index * 0.2,
				y: index * 0.1,
				size: 10,
				color: '#44a37f',
				label: id,
				path: id,
				isPrimary: index === 0,
				isBend: false,
			},
		]),
	);
	return {
		nodes: () => [...nodeAttributes.keys()],
		edges: () => [],
		hasNode: (nodeId: string) => nodeAttributes.has(nodeId),
		getAttribute: () => undefined,
		getNodeAttributes: (nodeId: string) => nodeAttributes.get(nodeId),
		getNodeAttribute: (nodeId: string, key: string) =>
			(
				nodeAttributes.get(nodeId) as
					Record<string, unknown> | undefined
			)?.[key],
		mergeNodeAttributes: (
			nodeId: string,
			attributes: Record<string, unknown>,
		) => {
			const previous = nodeAttributes.get(nodeId);
			if (previous) {
				nodeAttributes.set(nodeId, { ...previous, ...attributes });
			}
		},
		getEdgeAttributes: vi.fn(),
		source: vi.fn(),
		target: vi.fn(),
		isDirected: vi.fn(() => false),
		forEachNode: vi.fn(),
		forEachEdge: vi.fn(),
	} as unknown as RuntimeGraph;
}

function rendererOptions(
	container: HTMLElement,
): Parameters<typeof Cube3DRenderer.create>[0] {
	return {
		graph: createGraph(['A.md', 'B.md']),
		container,
		palette,
		manualLayout: {
			nodes: { 'A.md': { x: 1, y: 1, groupId: 'cube-front' } },
			groups: [],
		},
		fadeDistance: 1.5,
		labelSize: 14,
		labelBold: false,
		labelItalic: false,
		labelPosition: 'right',
		labelOffset: 1,
		labelLightTextColor: '#111111',
		labelLightBackgroundColor: '#ffffff',
		labelLightBackgroundOpacity: 0.82,
		labelDarkTextColor: '#ffffff',
		labelDarkBackgroundColor: '#000000',
		labelDarkBackgroundOpacity: 0.62,
		labelDensity: 0.8,
		forceLabels: false,
		threeLabelResolution: 'standard',
		cubeFaceOpacity: 0.55,
		cubeSize: 180,
		cubeFreeCamera: true,
		enableForceLayout: false,
		isStale: () => false,
	};
}

describe('Cube3DRenderer smoke', () => {
	beforeEach(() => {
		canvasTextures.length = 0;
		frameColors.length = 0;
		labelScale.mockClear();
		labelText.mockClear();
		labelCorner.mockClear();
		vi.stubGlobal('window', {
			devicePixelRatio: 1,
			requestAnimationFrame: (callback: FrameRequestCallback) => {
				callback(0);
				return 1;
			},
			cancelAnimationFrame: vi.fn(),
		});
		vi.stubGlobal(
			'ResizeObserver',
			class {
				constructor(_callback: ResizeObserverCallback) {}
				observe(): void {}
				disconnect(): void {}
			},
		);
	});

	it('creates, updates graph and layout, then destroys without throwing', async () => {
		const renderer = await Cube3DRenderer.create(
			rendererOptions(createContainer()),
		);

		expect(renderer).toBeDefined();
		expect(labelCorner).toHaveBeenCalledWith(0, 0, 4, 0);
		expect(labelText).toHaveBeenCalledWith('A.md', 5, 10);
		expect(labelScale).toHaveBeenCalledWith(1, 1);
		expect(frameColors.slice(-6)).toEqual(Array(6).fill(palette.edge));
		renderer?.setPalette({ ...palette, edge: '#abcdef' });
		expect(frameColors.slice(-6)).toEqual(Array(6).fill('#abcdef'));
		renderer?.setSelectedGroup('cube-front');
		expect(frameColors.slice(-6)).toContain(palette.selected);
		const initialTextures = [...canvasTextures];
		expect(() => {
			renderer?.setThreeLabelResolution('ultra');
			expect(labelScale).toHaveBeenCalledWith(4, 4);
			renderer?.setGraph(createGraph(['C.md']));
			expect(
				initialTextures.some(
					(texture) => texture.dispose.mock.calls.length > 0,
				),
			).toBe(true);
			renderer?.setManualLayout({
				nodes: { 'C.md': { x: 0, y: 0, groupId: 'cube-front' } },
				groups: [],
			});
			renderer?.kill();
			expect(
				canvasTextures.every(
					(texture) => texture.dispose.mock.calls.length > 0,
				),
			).toBe(true);
		}).not.toThrow();
	});

	it('moves existing labels without rebuilding the Cube scene or textures', async () => {
		const renderer = await Cube3DRenderer.create(
			rendererOptions(createContainer()),
		);
		if (!renderer) throw new Error('Missing renderer');
		const { nodeObjects } = renderer as unknown as {
			nodeObjects: Map<string, { mesh: Sprite; label: Sprite }>;
		};
		const node = nodeObjects.get('A.md')!;
		const { mesh, label } = node;
		const center = mesh.position.clone();
		const textures = canvasTextures.length;
		const radius = mesh.scale.x / 2;
		expect(label.position.x).toBeCloseTo(center.x + radius + 14);
		renderer.setLabelPosition('left');
		expect(label.position.x).toBeCloseTo(center.x - radius - 14);
		renderer.setLabelOffset(2);
		expect(label.position.x).toBeCloseTo(center.x - radius - 28);
		renderer.setLabelPosition('top');
		expect(label.position.x).toBeCloseTo(center.x);
		expect(label.position.y).toBeCloseTo(center.y + radius + 28 * 0.9);
		expect(nodeObjects.get('A.md')).toBe(node);
		expect(node.label).toBe(label);
		expect(mesh.position).toEqual(center);
		expect(canvasTextures).toHaveLength(textures);
		for (const texture of canvasTextures)
			expect(texture.dispose).not.toHaveBeenCalled();
		renderer.kill();
	});

	it('fits the projected frame and node sprites on open, resize and Fit without resetting manual zoom or pan on resize', async () => {
		const three = await vi.importActual<typeof import('three')>('three');
		const container = createContainer();
		let width = 1102,
			height = 541;
		container.getBoundingClientRect = () => ({ width, height }) as DOMRect;
		const renderer = await Cube3DRenderer.create(
			rendererOptions(container),
		);
		if (!renderer) throw new Error('Missing renderer');
		const { camera, cubeGroup, nodeObjects } = renderer as unknown as {
			camera: PerspectiveCamera & { far: number };
			cubeGroup: Group;
			nodeObjects: Map<string, { mesh: Sprite }>;
		};
		function checkProjection(size: number) {
			expect(renderer?.getZoomLevel()).toBeCloseTo(100);
			expect(camera.aspect).toBeCloseTo(width / height);
			const view = new three.PerspectiveCamera(
				camera.fov,
				camera.aspect,
				1,
				camera.far,
			);
			view.position.z = camera.position.z;
			view.updateMatrixWorld();
			const rotation = new three.Euler(-0.4, 0.65, 0);
			const visible = (point: import('three').Vector3) => {
				const projected = point.project(view);
				expect(
					Math.max(Math.abs(projected.x), Math.abs(projected.y)),
				).toBeLessThan(0.95);
				expect(Math.abs(projected.z)).toBeLessThan(1);
			};
			for (const x of [-size, size])
				for (const y of [-size, size])
					for (const z of [-size, size]) {
						visible(
							new three.Vector3(x, y, z).applyEuler(rotation),
						);
					}
			for (const { mesh } of nodeObjects.values()) {
				const { x, y, z } = mesh.position;
				const center = new three.Vector3(x, y, z).applyEuler(rotation);
				const radius = mesh.scale.x / 2;
				for (const sign of [-1, 1])
					visible(
						center
							.clone()
							.add(
								new three.Vector3(
									sign * radius,
									sign * radius,
									0,
								),
							),
					);
			}
		}
		checkProjection(180);
		renderer.pan(18, 20);
		const offset = cubeGroup.position.clone();
		renderer.setZoomLevel(150);
		width = 310;
		height = 800;
		renderer.resize();
		expect(renderer.getZoomLevel()).toBeCloseTo(150);
		expect(cubeGroup.position).toEqual(offset);
		renderer.setCubeSize(320);
		expect(renderer.getZoomLevel()).toBeCloseTo(150);
		renderer.fit();
		expect(cubeGroup.position).toEqual(new Vector3());
		checkProjection(320);
		width = 1050;
		height = 500;
		renderer.resize();
		checkProjection(320);
		renderer.setCubeSize(120);
		checkProjection(120);
		renderer.kill();
	});

	it('colors selection without fading other nodes', async () => {
		const renderer = await Cube3DRenderer.create(
			rendererOptions(createContainer()),
		);
		const nodes = (
			renderer as unknown as {
				nodeObjects: Map<string, { mesh: Sprite; color: string }>;
			}
		).nodeObjects;
		const selected = nodes.get('A.md')!;
		const other = nodes.get('B.md')!;
		const initialOtherOpacity = other.mesh.material.opacity;

		renderer?.setSelected('A.md');

		expect((selected.mesh.material as SpriteMaterial).color.value).toBe(
			palette.selected,
		);
		expect((other.mesh.material as SpriteMaterial).color.value).toBe(
			other.color,
		);
		expect(other.mesh.material.opacity).toBe(initialOtherOpacity);

		renderer?.togglePinnedHover('A.md');
		expect(other.mesh.material.opacity).toBeLessThan(initialOtherOpacity);

		renderer?.setSelected(undefined);
		expect((selected.mesh.material as SpriteMaterial).color.value).toBe(
			selected.color,
		);
		renderer?.kill();
	});
});
