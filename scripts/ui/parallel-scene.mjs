import { startContextBadges } from '@/ui/workspace/context-badges';
import Graph from 'graphology';
import { assignParallelEdgeLanes } from '@/graph/model/parallel-edges';
import { SigmaRenderer } from '@/graph/renderers/sigma/sigma-renderer';
import { bindGraphEvents } from '@/graph/renderers/sigma/sigma-events';
import { G6Renderer } from '@/graph/renderers/g6/g6-renderer';
import { createWorkspaceState } from '@/workspace/state/workspace-state';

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
const settle = async () => {
	for (let i = 0; i < 5; i++) await frame();
};
const charts = [];
const hits = [];
async function init() {
	document.body.style.cssText =
		'margin:0;display:flex;background:white;font:16px sans-serif';
	for (const kind of ['Sigma', 'G6']) {
		const panel = document.body.appendChild(document.createElement('div'));
		panel.style.cssText = 'width:480px;text-align:center;color:#303040';
		const title = panel.appendChild(document.createElement('div'));
		title.style.cssText = 'height:42px;line-height:42px;font-weight:600';
		title.textContent = kind;
		const container = panel.appendChild(document.createElement('div'));
		container.style.cssText =
			'text-align:left;position:relative;width:480px;height:340px;overflow:hidden';
		const graph = new Graph({ multi: true });
		for (const [id, x, y] of [
			['a', -100, 0],
			['b', 100, 0],
			['c', 0, -105],
			['d', 0, 105],
			['l', -200, 0],
			['r', 200, 0],
		]) {
			graph.addNode(id, {
				x,
				y,
				label: '',
				size: 10,
				color: palette.node,
				isEmpty: id === 'a',
				type: 'circle',
				hidden: id === 'l' || id === 'r',
				opacity: 1,
			});
		}
		for (const [a, b] of [
			['a', 'b'],
			['b', 'a'],
			['a', 'c'],
			['c', 'a'],
			['b', 'c'],
			['c', 'b'],
			['d', 'a'],
			['d', 'b'],
		]) {
			graph.addDirectedEdgeWithKey(a + b, a, b, {
				type: 'arrow',
				size: 2.5,
				arrowSize: 1.25,
				color: a === 'd' ? palette.edge : '#ef2525',
				lineStyle: 'solid',
				hidden: false,
				opacity: 1,
				relation: 'related',
				label: '',
			});
		}
		assignParallelEdgeLanes(graph);
		const options = {
			...createWorkspaceState(200),
			container,
			graph,
			palette,
			isStale: () => false,
		};
		const renderer =
			kind === 'Sigma'
				? new SigmaRenderer(options)
				: await G6Renderer.create(options);
		if (kind === 'Sigma')
			bindGraphEvents(renderer, {
				onSelect() {},
				onOpen() {},
				onHover() {},
				onSelectEdge: (id) => hits.push(id),
			});
		const badges = container.appendChild(document.createElement('canvas'));
		badges.style.cssText =
			'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:5';
		const ids = new Set(['a']);
		startContextBadges(
			badges,
			() => renderer,
			() => ids,
		);
		charts.push(renderer);
		renderer.fit();
	}
	await settle();
}
// Sample the composited CDP screenshot, including WebGL and the overlay.
async function measure(png) {
	const image = new Image();
	image.src = 'data:image/png;base64,' + png;
	await image.decode();
	const surface = document.createElement('canvas');
	surface.width = image.width;
	surface.height = image.height;
	const ctx = surface.getContext('2d');
	ctx.drawImage(image, 0, 0);
	const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
	return charts.map((chart, index) => {
		const center = chart.graphToViewportPosition({ x: 0, y: 0 });
		const cx = Math.round(index * 480 + center.x),
			cy = Math.round(42 + center.y);
		const bands = [];
		let last = -Infinity;
		for (let y = cy - 36; y <= cy + 36; y++) {
			const i = (y * image.width + cx) * 4;
			if (pixels[i] - pixels[i + 1] < 65) continue;
			if (y !== last + 1) bands.push([]);
			bands.at(-1).push(y - cy + 0.5);
			last = y;
		}
		const anchor = chart.getNodeBadgeAnchor('a');
		const x0 = Math.round(index * 480 + anchor.x + anchor.radius * 1.25);
		const y0 = Math.round(42 + anchor.y - anchor.radius * 1.25);
		let ink = 0;
		const radius = Math.ceil(anchor.radius * 0.65);
		for (let y = y0 - radius; y <= y0 + radius; y++)
			for (let x = x0 - radius; x <= x0 + radius; x++) {
				const i = (y * image.width + x) * 4;
				if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) < 190)
					ink++;
			}
		return {
			centers: bands.map((b) => (b[0] + b.at(-1)) / 2),
			badgeInk: ink,
		};
	});
}
window.check = {
	init,
	hits,
	measure,
	async zoom(level) {
		for (const c of charts) c.setZoomLevel(level);
		await settle();
	},
	async style(value) {
		charts[0].setParallelEdgeStyle(value);
		await settle();
	},
	read() {
		const c = charts[0],
			canvas = document.querySelector('.sigma-parallel-edges'),
			ctx = canvas.getContext('2d');
		const { x, y } = c.graphToViewportPosition({ x: 0, y: 0 });
		const ratio = canvas.width / canvas.clientWidth;
		const runs = [];
		let previous = false;
		for (let i = -Math.round(40 * ratio); i <= 40 * ratio; i++) {
			const alpha = ctx.getImageData(
				Math.floor(x * ratio),
				Math.floor(y * ratio) + i,
				1,
				1,
			).data[3];
			if (alpha > 50) {
				if (!previous) runs.push([]);
				runs.at(-1).push(i / ratio);
			}
			previous = alpha > 50;
		}
		return {
			level: c.getZoomLevel(),
			style: c.parallelEdgeStyle,
			lanes: runs.map((run) => {
				const delta = (run[0] + run.at(-1)) / 2;
				return {
					delta,
					x: x + canvas.getBoundingClientRect().left,
					y: y + delta + canvas.getBoundingClientRect().top,
					id: c.getEdgeAtViewportPosition({ x, y: y + delta }),
				};
			}),
		};
	},
};
