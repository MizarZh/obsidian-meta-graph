import process from 'node:process';
import { Buffer } from 'node:buffer';
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
// Use a disposable profile and inherited pipes. Never attach to a running browser.
export async function runScene(
	{ entry, dir, width, height, hardware = false },
	check,
) {
	if (hardware && process.env.WAYLAND_DISPLAY !== 'meta-graph-test')
		throw Error('Launch through with-virtual-display.sh');
	mkdirSync(dir, { recursive: true });
	const bundle = await build({
		entryPoints: [entry],
		bundle: true,
		write: false,
		alias: { '@': resolve('src') },
		format: 'iife',
		platform: 'browser',
		define: { 'process.env.NODE_ENV': '"production"' },
	});
	const profile = mkdtempSync(join(dir, 'meta-graph-cdp-'));
	const child = spawn(
		process.env.CHROME_BIN ?? 'chromium-browser',
		[
			...(hardware
				? ['--ozone-platform=wayland', '--no-default-browser-check']
				: ['--headless', '--use-angle=swiftshader']),
			'--remote-debugging-pipe',
			'--user-data-dir=' + profile,
			'--no-first-run',
			'--disable-background-networking',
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
	const timeout = setTimeout(() => child.kill(), hardware ? 180000 : 60000);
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
			width,
			height,
			deviceScaleFactor: 1,
			mobile: false,
		});
		await evaluate(bundle.outputFiles[0].text + '\n;void 0');
		await check({ evaluate, send, save, errors });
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
}
