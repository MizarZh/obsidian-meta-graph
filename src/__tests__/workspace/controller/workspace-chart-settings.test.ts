import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { WorkspaceIndexService } from '@/workspace/services/workspace-index-service';
import { WorkspaceController } from '@/workspace/workspace-controller';
import {
	normalizeMetaGraphDocument,
	DEFAULT_GRAPH_REPEL_FORCE,
	MAX_FLOW_CORNER_RADIUS,
} from '@/workspace/meta-graph-model';
import {
	normalizeLayout,
	createDefaultLayout,
} from '@/workspace/meta-graph/layout';

vi.mock('obsidian', () => ({ TFile: class {}, TFolder: class {} }));

function controllerFor(chart: unknown) {
	const document = normalizeMetaGraphDocument({ charts: [chart] }, 100, 1.5);
	return new WorkspaceController(
		{} as App,
		{} as WorkspaceIndexService,
		100,
		false,
		false,
		1.5,
		document,
	);
}

describe('workspace chart settings facade', () => {
	it('keeps legacy layout values and interactive fallbacks distinct', () => {
		const controller = controllerFor({
			type: 'graph',
			layout: { spacing: -2, repelForce: -5 },
		});
		expect(controller.snapshot.graphSpacing).toBe(-2);
		expect(controller.snapshot.graphRepelForce).toBe(
			DEFAULT_GRAPH_REPEL_FORCE,
		);
		controller.setGraphSpacing(-2);
		controller.setGraphRepelForce(-5);
		expect(controller.snapshot.graphSpacing).toBe(1);
		expect(controller.snapshot.graphRepelForce).toBe(1);
		expect(controller.getDocument().charts[0]?.layout).toMatchObject({
			spacing: 1,
			repelForce: 1,
		});
	});

	it('uses the same display limits for loaded data and edits and skips duplicate notifications', () => {
		const controller = controllerFor({
			type: 'graph',
			display: {
				labelMaxWidth: 19.75,
				labelDensity: 5,
				cubeSize: 0,
				cubeFaceOpacity: -1,
			},
		});
		const listener = vi.fn();
		const unsubscribe = controller.subscribe(listener);
		expect(controller.snapshot).toMatchObject({
			labelMaxWidth: 19,
			labelDensity: 1,
			cubeSize: 120,
			cubeFaceOpacity: 0.05,
		});
		controller.setLabelMaxWidth(19.5);
		controller.setLabelDensity(5);
		controller.setCubeSize(100);
		controller.setCubeFaceOpacity(-1);
		expect(listener).toHaveBeenCalledTimes(1);
		controller.setLabelMaxWidth(40.5);
		expect(listener).toHaveBeenCalledTimes(2);
		expect(controller.getDocument().charts[0]?.display.labelMaxWidth).toBe(
			40,
		);
		unsubscribe();
	});

	it('respects a supplied Flow fallback and caps both restored and edited radii', () => {
		const fallback = { ...createDefaultLayout('flow'), cornerRadius: 17 };
		expect(
			normalizeLayout({ cornerRadius: -1 }, fallback, 'flow')
				.cornerRadius,
		).toBe(17);
		expect(
			normalizeLayout({}, { ...fallback, cornerRadius: 500 }, 'flow')
				.cornerRadius,
		).toBe(MAX_FLOW_CORNER_RADIUS);
		const controller = controllerFor({
			type: 'flow',
			layout: { cornerRadius: 500 },
		});
		expect(controller.snapshot.flowCornerRadius).toBe(
			MAX_FLOW_CORNER_RADIUS,
		);
		controller.setFlowCornerRadius(Number.NaN);
		expect(controller.snapshot.flowCornerRadius).toBe(0);
		controller.setFlowCornerRadius(500);
		expect(controller.snapshot.flowCornerRadius).toBe(
			MAX_FLOW_CORNER_RADIUS,
		);
		expect(controller.snapshot.layoutRevision).toBe(0);
	});
});
