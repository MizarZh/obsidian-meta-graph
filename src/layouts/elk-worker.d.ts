declare module 'elkjs/lib/elk-worker.min.js' {
	/** Local adapter exported by elkjs, also available without a bundler. */
	export const Worker: new () => Worker;
	/** esbuild exposes the same distribution as a standalone worker script. */
	export const workerSource: (() => string) | undefined;
}
