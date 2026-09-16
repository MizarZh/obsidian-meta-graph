import { NodeProgram, type ProgramInfo } from 'sigma/rendering';
import type { NodeDisplayData, RenderParams } from 'sigma/types';
import { floatColor } from 'sigma/utils';
import type {
	RuntimeNodeAttributes,
	RuntimeEdgeAttributes,
} from '@/graph/model/graphology-adapter';

type Uniform =
	'u_sizeRatio' | 'u_correctionRatio' | 'u_matrix' | 'u_graphScale';

/** Two triangles; the picking pass covers the entire frame, including its text. */
export class FlowTextNodeProgram extends NodeProgram<
	Uniform,
	RuntimeNodeAttributes,
	RuntimeEdgeAttributes
> {
	protected getTextBoxScale(): number {
		return 1;
	}

	getDefinition() {
		return {
			VERTICES: 6,
			METHOD: WebGLRenderingContext.TRIANGLES,
			UNIFORMS: [
				'u_sizeRatio',
				'u_correctionRatio',
				'u_matrix',
				'u_graphScale',
			] as const,
			ATTRIBUTES: [
				{
					name: 'a_position',
					size: 2,
					type: WebGLRenderingContext.FLOAT,
				},
				{
					name: 'a_dimensions',
					size: 2,
					type: WebGLRenderingContext.FLOAT,
				},
				{
					name: 'a_border',
					size: 1,
					type: WebGLRenderingContext.FLOAT,
				},
				...['a_color', 'a_background', 'a_id'].map((name) => ({
					name,
					size: 4,
					type: WebGLRenderingContext.UNSIGNED_BYTE,
					normalized: true,
				})),
			],
			CONSTANT_ATTRIBUTES: [
				{
					name: 'a_corner',
					size: 2,
					type: WebGLRenderingContext.FLOAT,
				},
			],
			CONSTANT_DATA: [
				[-1, -1],
				[1, -1],
				[-1, 1],
				[-1, 1],
				[1, -1],
				[1, 1],
			],
			VERTEX_SHADER_SOURCE: `
attribute vec2 a_position;
attribute vec2 a_dimensions;
attribute vec2 a_corner;
attribute float a_border;
attribute vec4 a_color;
attribute vec4 a_background;
attribute vec4 a_id;
uniform mat3 u_matrix;
uniform float u_sizeRatio;
uniform float u_graphScale;
uniform float u_correctionRatio;
varying float v_border;
varying vec2 v_position;
varying vec2 v_halfSize;
varying vec4 v_color;
varying vec4 v_background;
void main() {
  vec2 offset = a_dimensions * a_corner * u_correctionRatio / u_sizeRatio * u_graphScale;
  gl_Position = vec4((u_matrix * vec3(a_position + offset, 1.0)).xy, 0.0, 1.0);
  v_border = a_border;
  v_position = a_corner * a_dimensions * 0.5;
  v_halfSize = a_dimensions * 0.5;
  #ifdef PICKING_MODE
  v_color = a_id;
  #else
  v_color = a_color;
  #endif
  v_color.a *= 255.0 / 254.0;
  v_background = a_background;
  v_background.a *= 255.0 / 254.0;
  #ifndef PICKING_MODE
  v_color.rgb *= v_color.a;
  v_background.rgb *= v_background.a;
  #endif
}`,
			FRAGMENT_SHADER_SOURCE: `
precision highp float;
varying float v_border;
varying vec2 v_position;
varying vec2 v_halfSize;
varying vec4 v_color;
varying vec4 v_background;
void main() {
  #ifdef PICKING_MODE
  gl_FragColor = v_color;
  #else
  vec2 inner = v_halfSize - abs(v_position);
  float border = 1.0 - smoothstep(v_border - 0.5, v_border, min(inner.x, inner.y));
  gl_FragColor = mix(v_background, v_color, border);
  #endif
}`,
		};
	}

	processVisibleItem(
		id: number,
		offset: number,
		data: NodeDisplayData,
	): void {
		const box = (
			data as NodeDisplayData & Pick<RuntimeNodeAttributes, 'flowTextBox'>
		).flowTextBox;
		this.array[offset++] = data.x;
		this.array[offset++] = data.y;
		this.array[offset++] = box?.width ?? 32;
		this.array[offset++] = box?.height ?? 24;
		this.array[offset++] =
			(data as NodeDisplayData & { textBoxBorderWidth?: number })
				.textBoxBorderWidth ?? 1.5;
		this.array[offset++] = floatColor(data.color);
		this.array[offset++] = floatColor(
			(data as NodeDisplayData & { textBoxBackground?: string })
				.textBoxBackground ?? '#ffffff',
		);
		this.array[offset] = id;
	}

	setUniforms(
		params: RenderParams,
		{ gl, uniformLocations }: ProgramInfo<Uniform>,
	): void {
		gl.uniform1f(uniformLocations.u_sizeRatio, params.sizeRatio);
		gl.uniform1f(
			uniformLocations.u_graphScale,
			this.getTextBoxScale() / this.renderer.scaleSize(1),
		);
		gl.uniform1f(
			uniformLocations.u_correctionRatio,
			params.correctionRatio,
		);
		gl.uniformMatrix3fv(uniformLocations.u_matrix, false, params.matrix);
	}
}

export function createFlowTextNodeProgram(getScale: () => number) {
	return class extends FlowTextNodeProgram {
		protected override getTextBoxScale(): number {
			return getScale();
		}
	};
}
