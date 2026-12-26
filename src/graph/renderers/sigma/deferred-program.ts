import type { RenderParams } from 'sigma/types';

interface SigmaProgram<Item extends unknown[], Label, Hover> {
	drawLabel: Label;
	drawHover?: Hover;
	reallocate(capacity: number): void;
	process(...item: Item): void;
	render(params: RenderParams): void;
	kill(): void;
}

function unallocated(): never {
	throw new Error('Sigma program used before allocation');
}

/**
 * Sigma constructs every registered program, including a second set for hover.
 * Only the first non-empty allocation needs WebGL resources. Keep the program
 * across empty frames so changing a style or hovering again doesn't recompile it.
 */
export function deferredProgram<
	Args extends unknown[],
	Item extends unknown[],
	Label,
	Hover,
>(Program: new (...args: Args) => SigmaProgram<Item, Label, Hover>) {
	return class {
		private program?: SigmaProgram<Item, Label, Hover>;
		private readonly args: Args;

		constructor(...args: Args) {
			this.args = args;
		}

		get drawLabel() {
			return this.program?.drawLabel;
		}

		get drawHover() {
			return this.program?.drawHover;
		}

		reallocate(capacity: number): void {
			if (!this.program && capacity > 0) {
				this.program = new Program(...this.args);
				// Bind once. Avoid spreading arguments for every node and edge.
				this.process = this.program.process.bind(this.program);
			}
			this.program?.reallocate(capacity);
		}

		process: (...item: Item) => void = unallocated;

		render(params: RenderParams): void {
			this.program?.render(params);
		}

		kill(): void {
			this.program?.kill();
			this.program = undefined;
			this.process = unallocated;
		}
	};
}
