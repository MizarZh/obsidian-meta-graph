import { getActiveChartStyle } from '@/workspace/state/chart-selectors';
import { describe, expect, it, vi } from 'vitest';
import {
	createWorkspaceSettingsActions,
	createWorkspaceSettingsView,
} from '@/ui/workspace/settings-ports';
import type { WorkspaceController } from '@/workspace/workspace-controller';
import { createWorkspaceState } from '@/workspace/state/workspace-state';

describe('workspace settings ports', () => {
	it('projects workspace state into domain views', () => {
		const base = createWorkspaceState(200);
		const state = {
			...base,
			connectionFields: ['related', 'related', 'leads-to'],
		};
		const view = createWorkspaceSettingsView(state, {
			metadataFields: ['status'],
			metadataFieldTypes: { status: 'text' },
			metadataFieldValues: { status: ['draft'] },
			filePaths: ['A.md'],
		});

		expect(view.graph.mode).toBe(state.mode);
		expect(view.graph).not.toHaveProperty('renderer');
		expect(view.labels.labelSize).toBe(state.labelSize);
		expect(view.labels.fadeDistance).toBe(state.fadeDistance);
		expect(view.labels.labelDensity).toBe(state.labelDensity);
		expect(view.query.currentQuery).toBe(state.query);
		expect(view.query.globalQuery).toBe(state.globalQuery);
		expect(view.styles.chart).toBe(getActiveChartStyle(state));
		expect(view.styles.chart.nodeOverrides).toBe(
			getActiveChartStyle(state).nodeOverrides,
		);
		expect(view.suggestions.flowRelationFields).toEqual([
			'related',
			'leads-to',
		]);
		expect(view.groups.grouping).toBe(state.grouping);
	});

	it('routes domain actions to the controller facade', () => {
		const setFlowDirection = vi.fn();
		const setGraphReturnForce = vi.fn();
		const setLabelSize = vi.fn();
		const setLabelDensity = vi.fn();
		const setFadeDistance = vi.fn();
		const updateGlobalQuery = vi.fn();
		const setNodeStyleRules = vi.fn();
		const updateGroup = vi.fn();
		const controller = {
			setFlowDirection,
			setGraphReturnForce,
			setLabelSize,
			setLabelDensity,
			setFadeDistance,
			updateGlobalQuery,
			setNodeStyleRules,
			updateGroup,
		} as unknown as WorkspaceController;
		const actions = createWorkspaceSettingsActions(controller);

		actions.graph.setFlowDirection('RL');
		actions.graph.setGraphReturnForce(1.6);
		actions.labels.setLabelSize(12);
		actions.labels.setLabelDensity(0.3);
		actions.labels.setFadeDistance(1.2);
		actions.query.updateGlobal({ maxNodes: 100 });
		actions.styles.setNodeRules([]);
		actions.groups.update('research', { name: 'Research' });

		expect(setFlowDirection).toHaveBeenCalledWith('RL');
		expect(setGraphReturnForce).toHaveBeenCalledWith(1.6);
		expect(setLabelSize).toHaveBeenCalledWith(12);
		expect(setLabelDensity).toHaveBeenCalledWith(0.3);
		expect(setFadeDistance).toHaveBeenCalledWith(1.2);
		expect(updateGlobalQuery).toHaveBeenCalledWith({ maxNodes: 100 });
		expect(setNodeStyleRules).toHaveBeenCalledWith([]);
		expect(updateGroup).toHaveBeenCalledWith('research', {
			name: 'Research',
		});
	});
});
