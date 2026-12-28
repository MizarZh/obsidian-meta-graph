import { GraphologyAdapter } from '@/graph/model/graphology-adapter';
import { SigmaRenderer } from '@/graph/renderers/sigma/sigma-renderer';
import { createWorkspaceState } from '@/workspace/state/workspace-state';
import {
	applyStableLayout,
	createLayoutSnapshot,
} from '@/layouts/stable-layout';

const palette = {
	node: '#393394',
	edge: '#868686',
	selected: '#ff8600',
	mutedNode: '#ccc',
	mutedEdge: '#ddd',
	label: '#222',
	labelBackground: '#fff',
	background: '#fff',
};
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const now = () => performance.now();
document.body.style.margin = '0';
const container = document.body.appendChild(document.createElement('div'));
container.style.cssText =
	'width:100vw;height:100vh;position:relative;overflow:hidden';
let renderer;

// Three forward dependencies per note, with short and long links across layers.
function fixture(count) {
	const nodes = Array.from({ length: count }, (_, i) => ({
		id: 'n' + i,
		path: 'n' + i,
		title: 'Note ' + i,
		folder: 'topic-' + (i % 10),
		tags: [],
		domains: [],
	}));
	const columns = Math.ceil(Math.sqrt(count));
	const positions = new Map(
		nodes.map(({ id }, i) => [
			id,
			{ x: i % columns, y: Math.floor(i / columns) },
		]),
	);
	const edges = nodes.flatMap(({ id }, i) =>
		[columns, columns + 1, 2 * columns + 3]
			.filter((d) => i + d < count)
			.map((d) => ({
				id: id + '-' + d,
				source: id,
				target: nodes[i + d].id,
				relation: 'leads-to',
				directed: true,
				sourcePath: id,
				sourceField: 'leads-to',
			})),
	);
	return new GraphologyAdapter(palette).fromProjection(
		{ nodes, edges, rootIds: new Set() },
		positions,
	);
}
async function measure(count, mode) {
	renderer?.kill();
	container.replaceChildren();
	const start = now();
	const graph = fixture(count);
	const state = {
		...createWorkspaceState(count),
		mode,
		flowLayout: 'stable-layered',
		flowDirection: 'LR',
		flowEdgeStyle: 'orthogonal',
		flowLaneSpacing: 1,
		flowLayerSpacing: 1,
		forceLayout: false,
	};
	const snapshot = createLayoutSnapshot();
	const beforeLayout = now();
	if (mode === 'flow')
		await applyStableLayout(graph, snapshot, graph.nodes(), state);
	const beforeRender = now();
	renderer = new SigmaRenderer({
		...state,
		graph,
		container,
		palette,
		edgeRoutes: snapshot.edgeRoutes,
		isStale: () => false,
	});
	const sigma = renderer.instance;
	renderer.fit();
	await frame();
	await frame();
	const ready = now();
	const canvas = sigma.getCanvases().nodes;
	const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
	const debug = gl.getExtension('WEBGL_debug_renderer_info');
	const gpu = debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
	const camera = sigma.getCamera();
	await new Promise((resolve) => setTimeout(resolve, 350));
	const home = camera.getState();
	const gaps = [];
	let draws = 0;
	sigma.on('afterRender', () => draws++);
	for (let i = 1; i <= 36; i++) {
		const a = (i * Math.PI) / 18;
		const t = now();
		camera.setState({
			...home,
			x: home.x + 0.08 * Math.sin(a),
			ratio: home.ratio * (0.75 + 0.25 * Math.cos(a)),
		});
		await frame();
		gaps.push(now() - t);
	}
	const rendered = draws;
	const delays = [];
	const listener = new AbortController();
	const ratios = [];
	let wheel;
	canvas.parentElement.addEventListener(
		'wheel',
		() => {
			wheel = now();
		},
		{ capture: true, signal: listener.signal },
	);
	sigma.on('afterRender', () => {
		if (wheel !== undefined) {
			delays.push(now() - wheel);
			ratios.push(camera.ratio);
			wheel = undefined;
		}
	});
	return {
		gpu,
		count: graph.order,
		layers: new Set(graph.mapNodes((_, a) => a.x)).size,
		edges: graph.size,
		routes: snapshot.edgeRoutes?.size ?? 0,
		mode,
		readyMs: ready - start,
		layoutMs: beforeRender - beforeLayout,
		rendererMs: ready - beforeRender,
		rendered,
		gaps,
		home,
		async finish() {
			await new Promise((resolve) => setTimeout(resolve, 250));
			listener.abort();
			return {
				delays,
				ratios,
				ratio: camera.ratio,
				lost: gl.isContextLost(),
				error: gl.getError(),
			};
		},
	};
}

window.startChart = async (n, mode) => {
	const { finish, ...data } = await measure(n, mode);
	window.finishChart = finish;
	return data;
};
