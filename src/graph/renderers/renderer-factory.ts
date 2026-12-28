import type { GraphRenderer } from '@/graph/renderers/renderer-capabilities';
import type {
	Cube3DRendererOptions,
	Force3DRendererOptions,
	GraphRendererOptions,
	RendererBaseOptions,
	PlanarRendererOptions,
} from '@/graph/renderers/renderer-options';

export async function createGraphRenderer(
	options: GraphRendererOptions,
): Promise<GraphRenderer | undefined> {
	if (options.isStale()) return undefined;
	if (options.kind === 'force-3d') {
		const { Force3DRenderer } =
			await import('@/graph/renderers/force-3d/force-3d-renderer');
		if (options.isStale()) return undefined;
		const forceOptions: Force3DRendererOptions = {
			...readRendererBaseOptions(options),
			enableForceLayout: options.enableForceLayout,
		};
		return Force3DRenderer.create(forceOptions);
	}

	if (options.kind === 'cube-3d') {
		const { Cube3DRenderer } =
			await import('@/graph/renderers/cube-3d/cube-3d-renderer');
		if (options.isStale()) return undefined;
		const cubeOptions: Cube3DRendererOptions = {
			...readRendererBaseOptions(options),
			manualLayout: options.manualLayout,
			cubeFaceOpacity: options.cubeFaceOpacity,
			cubeSize: options.cubeSize,
			cubeFreeCamera: options.cubeFreeCamera,
			enableForceLayout: options.enableForceLayout,
		};
		return Cube3DRenderer.create(cubeOptions);
	}

	const { SigmaRenderer } =
		await import('@/graph/renderers/sigma/sigma-renderer');
	if (options.isStale()) return undefined;
	const sigmaOptions: PlanarRendererOptions = {
		...readRendererBaseOptions(options),
		edgeRoutes: options.edgeRoutes,
		parallelEdgeStyle: options.parallelEdgeStyle,
		scaleLabelsWithZoom: options.scaleLabelsWithZoom,
	};
	return new SigmaRenderer(sigmaOptions);
}

function readRendererBaseOptions(
	options: GraphRendererOptions,
): RendererBaseOptions {
	return {
		exportPixelRatio: options.exportPixelRatio,
		graph: options.graph,
		container: options.container,
		palette: options.palette,
		fadeDistance: options.fadeDistance,
		labelSize: options.labelSize,
		labelBold: options.labelBold,
		labelItalic: options.labelItalic,
		labelPosition: options.labelPosition,
		labelOffset: options.labelOffset,
		labelMaxWidth: options.labelMaxWidth,
		labelLightTextColor: options.labelLightTextColor,
		labelLightBackgroundColor: options.labelLightBackgroundColor,
		labelLightBackgroundOpacity: options.labelLightBackgroundOpacity,
		labelDarkTextColor: options.labelDarkTextColor,
		labelDarkBackgroundColor: options.labelDarkBackgroundColor,
		labelDarkBackgroundOpacity: options.labelDarkBackgroundOpacity,
		labelDensity: options.labelDensity,
		forceLabels: options.forceLabels,
		avoidLabelOverlap: options.avoidLabelOverlap,
		threeLabelResolution: options.threeLabelResolution,
		isStale: options.isStale,
	};
}
