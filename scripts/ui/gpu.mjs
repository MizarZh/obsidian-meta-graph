import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { runScene } from './cdp.mjs';
import { environment } from '../baseline/environment.mjs';

const root = resolve('reports/gpu');
mkdirSync(root, { recursive: true });
const dir = mkdtempSync(join(root, 'run-'));
console.log(dir);
const baseline = process.argv[2]
	? JSON.parse(readFileSync(process.argv[2], 'utf8'))
	: undefined;
const fixture = 'layered-grid-v1';
const regressions = [];
const report = { fixture, environment: environment(), results: [] };
const q = (a, p) =>
	Number(
		[...a].sort((a, b) => a - b)[Math.ceil(a.length * p) - 1].toFixed(2),
	);
await runScene(
	{
		entry: 'scripts/ui/gpu-scene.mjs',
		dir,
		width: 1360,
		height: 880,
		hardware: true,
	},
	async ({ evaluate, send, save, errors }) => {
		report.browser = (await send('Browser.getVersion')).product;
		for (const count of [1000, 5000])
			for (const mode of ['graph', 'flow']) {
				const result = await evaluate(
					'startChart(' + count + ',"' + mode + '")',
				);
				assert.ok(
					result.gpu &&
						!/swiftshader|llvmpipe|software|softpipe|lavapipe/i.test(
							result.gpu,
						),
					'Hardware GPU required: ' + result.gpu,
				);
				assert.equal(result.count, count);
				assert.ok(
					result.layers >= Math.floor(Math.sqrt(count)),
					'Degenerate scene',
				);
				assert.equal(result.rendered, 36);
				if (mode === 'flow') assert.equal(result.routes, result.edges);
				for (const sign of [-1, 1])
					for (let i = 0; i < 8; i++) {
						await send('Input.dispatchMouseEvent', {
							type: 'mouseWheel',
							x: 670,
							y: 433,
							deltaX: 0,
							deltaY: sign * 16,
						});
						await new Promise((resolve) => setTimeout(resolve, 32));
					}
				Object.assign(result, await evaluate('finishChart()'));
				assert.ok(!result.lost && !result.error);
				assert.ok(Math.abs(result.home.ratio - result.ratio) < 1e-6);
				assert.equal(result.delays.length, 16);
				assert.ok(
					result.ratios[7] < result.home.ratio * 0.85,
					'Wheel did not zoom in',
				);
				assert.deepEqual(errors, []);
				await save(mode + '-' + count);
				const metrics = {
					mode,
					count,
					edges: result.edges,
					ready: Math.round(result.readyMs),
					layout: Math.round(result.layoutMs),
					moveP50: q(result.gaps, 0.5),
					moveP95: q(result.gaps, 0.95),
					wheelP50: q(result.delays, 0.5),
					wheelP95: q(result.delays, 0.95),
				};
				console.log(JSON.stringify(metrics), result.gpu);
				if (baseline) {
					assert.equal(baseline.fixture, fixture);
					assert.equal(baseline.browser, report.browser);
					const previous = baseline.results.find(
						(r) => r.mode === mode && r.count === count,
					);
					assert.equal(previous?.gpu, result.gpu);
					assert.equal(previous.edges, result.edges);
					for (const k of ['moveP50', 'wheelP50']) {
						const ref = previous.metrics[k];
						if (metrics[k] > ref * 1.3 + 5)
							regressions.push({
								mode,
								count,
								k,
								ref,
								value: metrics[k],
							});
					}
				}
				report.results.push({ ...result, metrics });
				writeFileSync(
					join(dir, 'results.json'),
					JSON.stringify(report, null, 2),
				);
			}
	},
);

assert.deepEqual(
	regressions,
	[],
	'Check sustained frame and wheel regressions: ' +
		JSON.stringify(regressions),
);
