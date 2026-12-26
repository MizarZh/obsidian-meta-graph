import { PLANAR_WHEEL_ZOOM_FACTOR } from './planar-viewport-scale';

const STEP_PX = 100;
const SETTLE_MS = 88;

type Input = Pick<WheelEvent, 'deltaY' | 'deltaMode'>;

/** A single accumulated target in zoom units, independent of render rate. */
export class PlanarWheel {
	private target?: number;
	private lastFrame = 0;
	private deadline = 0;

	get pending(): boolean {
		return this.target !== undefined;
	}

	push(
		event: Input,
		current: number,
		min: number,
		max: number,
		now: number,
	): void {
		if (!Number.isFinite(event.deltaY) || !event.deltaY) return;
		const pixels = !event.deltaMode;
		const steps = pixels ? event.deltaY / STEP_PX : Math.sign(event.deltaY);
		const base = this.target ?? current;
		const target = Math.min(
			max,
			Math.max(min, base * PLANAR_WHEEL_ZOOM_FACTOR ** -steps),
		);
		if (Math.abs(target - current) < current * 1e-9) {
			this.cancel();
			return;
		}
		if (this.target === target) return;
		// Keep the time since the last frame when more wheel events arrive.
		// Restarting the easing at every event can starve a busy renderer.
		if (!this.pending) this.lastFrame = now;
		this.target = target;
		this.deadline =
			pixels && Math.abs(event.deltaY) < 80 ? 0 : now + SETTLE_MS;
	}

	step(current: number, now: number): number {
		const target = this.target;
		if (target === undefined) return current;
		if (!this.deadline || now >= this.deadline) {
			this.cancel();
			return target;
		}
		// A RAF timestamp may precede input dispatched in the same frame.
		// Guarantee progress without advancing an entire wheel step at once.
		const dt = Math.max(1, now - this.lastFrame);
		const remaining = Math.max(1, this.deadline - now);
		this.lastFrame = Math.max(this.lastFrame, now);
		const weight = 1 - (remaining / (remaining + dt)) ** 2;
		return current * (target / current) ** weight;
	}

	cancel(): void {
		this.target = undefined;
	}
}
