import process from 'node:process';
import { Buffer } from 'node:buffer';
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
// Use a disposable profile and inherited pipes. No port or existing browser is involved.
const dir = resolve('reports/parallel-edges');
mkdirSync(dir, { recursive: true });
const bundle = await build({
	entryPoints: ['scripts/ui/parallel-scene.mjs'],
	bundle: true,
	write: false,
	alias: { '@': resolve('src') },
	format: 'iife',
	platform: 'browser',
	define: { 'process.env.NODE_ENV': '"production"' },
});
const profile = mkdtempSync(join(tmpdir(), 'meta-graph-cdp-'));
const child = spawn(
	process.env.CHROME_BIN ?? 'chromium-browser',
	[
		'--headless',
		'--remote-debugging-pipe',
		'--user-data-dir=' + profile,
		'--no-first-run',
		'--disable-background-networking',
		'--use-angle=swiftshader',
		'about:blank',
	],
	{ stdio: ['ignore', 'ignore', 'inherit', 'pipe', 'pipe'] },
);
const pending = new Map();
let failure;
function fail(error) {
	failure = error;
	for (const p of pending.values()) p.reject(error);
	pending.clear();
}
child.on('error', fail);
for (const pipe of [child.stdio[3], child.stdio[4]]) pipe.on('error', fail);
let serial = 0,
	buffer = '',
	sessionId;
const errors = [];
child.stdio[4].setEncoding('utf8').on('data', (chunk) => {
	buffer += chunk;
	while (buffer.includes('\0')) {
		const end = buffer.indexOf('\0');
		const m = JSON.parse(buffer.slice(0, end));
		buffer = buffer.slice(end + 1);
		if (m.method === 'Runtime.exceptionThrown')
			errors.push(m.params.exceptionDetails.exception?.description);
		const p = pending.get(m.id);
		if (!p) continue;
		pending.delete(m.id);
		if (m.error) p.reject(new Error(m.error.message));
		else p.resolve(m.result);
	}
});
function send(method, params = {}) {
	return new Promise((resolve, reject) => {
		if (failure) return reject(failure);
		const id = ++serial;
		pending.set(id, { resolve, reject });
		child.stdio[3].write(
			JSON.stringify({ id, method, params, sessionId }) + '\0',
		);
	});
}
child.on('exit', () => fail(new Error('Chromium exited')));
const evaluate = async (expression) => {
	const r = await send('Runtime.evaluate', {
		expression,
		awaitPromise: true,
		returnByValue: true,
	});
	if (r.exceptionDetails)
		throw new Error(
			r.exceptionDetails.exception?.description ??
				r.exceptionDetails.text,
		);
	return r.result.value;
};
const save = async (name) =>
	writeFileSync(
		join(dir, name + '.png'),
		Buffer.from((await send('Page.captureScreenshot')).data, 'base64'),
	);
const timeout = setTimeout(() => child.kill(), 60000);
try {
	const { targetId } = await send('Target.createTarget', {
		url: 'about:blank',
	});
	({ sessionId } = await send('Target.attachToTarget', {
		targetId,
		flatten: true,
	}));
	await send('Runtime.enable');
	await send('Emulation.setDeviceMetricsOverride', {
		width: 960,
		height: 382,
		deviceScaleFactor: 1,
		mobile: false,
	});
	await evaluate(bundle.outputFiles[0].text + '\n;void 0');
	await evaluate('check.init()');
	await save('comparison');
	const browser = await send('Browser.getVersion');
	const readings = [];
	for (const level of [100, 50, 150]) {
		await evaluate('check.zoom(' + level + ')');
		const data = await evaluate('check.read()');
		const { data: png } = await send('Page.captureScreenshot');
		data.paint = await evaluate('check.measure("' + png + '")');
		console.log(JSON.stringify(data));
		readings.push(data);
		for (const { centers, badgeInk } of data.paint) {
			assert.equal(centers.length, 2);
			assert.ok(badgeInk > 0, 'Missing badge at expected node corner');
			for (let i = 0; i < 2; i++)
				assert.ok(
					Math.abs(centers[i] - data.paint[0].centers[i]) <= 1.5,
					'Sigma/G6 lane mismatch',
				);
		}

		assert.equal(data.style, 'curve');
		assert.deepEqual(data.lanes.map((l) => l.id).sort(), ['ab', 'ba']);
		for (const lane of data.lanes) {
			assert.ok(
				Math.abs(Math.abs(lane.delta) - (7.5 * level) / 100) < 1.6,
			);
			// Separate clicks so Sigma does not interpret the pair as a zoom gesture.
			await new Promise((done) => setTimeout(done, 400));
			for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
				await send('Input.dispatchMouseEvent', {
					type,
					x: lane.x,
					y: lane.y,
					button: type === 'mouseMoved' ? 'none' : 'left',
					clickCount: 1,
				});
			await evaluate(
				'new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(0))))',
			);

			assert.equal(await evaluate('check.hits.at(-1)'), lane.id);
		}
	}
	await evaluate('check.zoom(100)');
	await evaluate('check.style("straight")');
	await save('straight');
	await evaluate('check.style("curve")');
	assert.deepEqual((await evaluate('check.read()')).lanes, readings[0].lanes);
	assert.deepEqual(errors, []);
	assert.equal(await evaluate('check.hits.length'), 6);
	writeFileSync(
		join(dir, 'checks.json'),
		JSON.stringify(
			{
				browser: browser.product,
				createdAt: new Date().toISOString(),
				fixture: 'reciprocal-triangle-v1',
				readings,
				hits: await evaluate('check.hits'),
				errors,
			},
			null,
			2,
		),
	);
} finally {
	sessionId = undefined;
	if (child.pid) {
		await send('Browser.close').catch(() => child.kill());
		await new Promise((resolve) => {
			if (child.exitCode !== null || child.signalCode) resolve();
			else child.once('exit', resolve);
		});
	}
	clearTimeout(timeout);
	rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
