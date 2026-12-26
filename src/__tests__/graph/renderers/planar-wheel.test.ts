import { expect, it } from 'vitest';
import { PlanarWheel } from '@/graph/renderers/planar-wheel';

it('accumulates a wheel burst consistently across different frame cadences', () => {
	for (const cadence of [1, 16, 70, 190]) {
		const w = new PlanarWheel();
		let z = 1;
		for (let i = 0; i < 4; i++) {
			w.push({ deltaY: -100, deltaMode: 0 }, z, 0.25, 4, i * cadence);
			const next = w.step(z, i * cadence + 1);
			expect(next).toBeGreaterThan(z);
			z = next;
		}
		expect(w.step(z, 1000)).toBeCloseTo(1.2 ** 4);
		expect(w.pending).toBe(false);
	}
});
it('returns to the starting zoom with equal opposite wheel input including merged events', () => {
	const w = new PlanarWheel();
	let z = 1;
	for (const [i, dy] of [-125, -125, 250].entries()) {
		w.push({ deltaY: dy, deltaMode: 0 }, z, 0.25, 4, i * 24);
		z = w.step(z, i * 24 + 12);
	}
	expect(w.step(z, 300)).toBeCloseTo(1);
});
it('keeps fine input proportional and drops pending animation when interrupted', () => {
	const w = new PlanarWheel();
	for (let i = 0; i < 5; i++)
		w.push({ deltaY: -5, deltaMode: 0 }, 1, 0.25, 4, i);
	expect(w.step(1, 8)).toBeCloseTo(1.2 ** 0.25);
	expect(w.pending).toBe(false);
	w.push({ deltaY: -100, deltaMode: 0 }, 1, 0.25, 4, 12);
	w.cancel();
	expect(w.step(1, 150)).toBe(1);
});
it('clamps the accumulated target without leaving a dead zone at a limit', () => {
	const w = new PlanarWheel();
	w.push({ deltaY: -900, deltaMode: 0 }, 3, 0.25, 4, 10);
	expect(w.step(3, 200)).toBe(4);
	w.push({ deltaY: 3, deltaMode: 1 }, 4, 0.25, 4, 250);
	expect(w.step(4, 400)).toBeCloseTo(4 / 1.2);
});
