import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { runScene } from './cdp.mjs';
const dir = resolve('reports/parallel-edges');
await runScene(
	{ entry: 'scripts/ui/parallel-scene.mjs', dir, width: 960, height: 382 },
	async ({ evaluate, send, save, errors }) => {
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
				assert.ok(
					badgeInk > 0,
					'Missing badge at expected node corner',
				);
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
				for (const type of [
					'mouseMoved',
					'mousePressed',
					'mouseReleased',
				])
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
		assert.deepEqual(
			(await evaluate('check.read()')).lanes,
			readings[0].lanes,
		);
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
	},
);
