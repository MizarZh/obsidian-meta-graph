import { tick } from 'svelte';
import { createRuleId } from '@/core/rule-id';
import type { StyleEditorRequest } from '@/ui/workspace/current-style-target';
import {
	moveRule,
	patchRule,
	removeRule,
	type StyleRuleScope,
} from '@/ui/filter/filter-style-rules';
import { planStyleRuleDrop } from '@/ui/filter/style-rule-drop';

export function initialStyleEditorState() {
	return {
		key: '',
		sourceLabel: undefined as string | undefined,
		workspaceDefaultOpen: true,
		chartOverridesOpen: true,
		ruleSectionsOpen: { global: true, current: true },
	};
}

type EditorState = ReturnType<typeof initialStyleEditorState>;

export function createStyleRuleEditor<T extends { id: string }>(
	state: EditorState,
	options: {
		read: (scope: StyleRuleScope) => T[];
		write: (scope: StyleRuleScope, rules: T[]) => void;
		transfer: (id: string, scope: StyleRuleScope) => void;
		create: (id: string) => T;
	},
) {
	const { read, write, transfer, create } = options;
	let handledRequest: StyleEditorRequest | undefined;

	function open(key: string, sourceLabel?: string) {
		state.key = key;
		state.sourceLabel = sourceLabel;
	}

	function handleRequest(
		request: StyleEditorRequest | undefined,
		header: () => HTMLElement,
		expand: () => void,
	): (() => void) | undefined {
		if (!request || request === handledRequest) return;
		handledRequest = request;
		open(
			request.key === 'Chart overrides' ? 'chart-override' : request.key,
			request.sourceLabel,
		);
		if (request.key === 'workspace-default')
			state.workspaceDefaultOpen = true;
		state.chartOverridesOpen = true;
		state.ruleSectionsOpen = { global: true, current: true };
		expand();
		let cancelled = false;
		void tick().then(() => {
			if (cancelled) return;
			const root = header()?.parentElement;
			const target =
				root?.querySelector(
					'.knowledge-workspace-style-rule-card.active',
				) ??
				Array.from(root?.querySelectorAll('h4') ?? [])
					.find((heading) => heading.textContent === request.key)
					?.closest('section');
			target?.scrollIntoView({ block: 'nearest' });
		});
		return () => {
			cancelled = true;
		};
	}

	function drop(
		payload: string,
		scope: StyleRuleScope,
		targetId?: string,
		after = true,
	) {
		const plan = planStyleRuleDrop(
			read('global'),
			read('current'),
			payload,
			scope,
			targetId,
			after,
		);
		if (!plan) return;
		if (plan.transferred) transfer(plan.id, scope);
		write(scope, plan.rules);
		state.ruleSectionsOpen[scope] = true;
		if (state.key === `${plan.sourceScope}:${plan.id}`)
			state.key = `${scope}:${plan.id}`;
	}

	return {
		state,
		read,
		write,
		open,
		handleRequest,
		drop,
		dragScope: createRuleId(),
		add(scope: StyleRuleScope) {
			const rule = create(createRuleId());
			write(scope, [...read(scope), rule]);
			state.ruleSectionsOpen[scope] = true;
			open(`${scope}:${rule.id}`);
		},
		patch(scope: StyleRuleScope, id: string, patch: Partial<T>) {
			write(scope, patchRule(read(scope), id, patch));
		},
		rename(scope: StyleRuleScope, id: string, value: string) {
			const name = value.trim() || undefined;
			write(
				scope,
				read(scope).map((rule) =>
					rule.id === id ? { ...rule, name } : rule,
				),
			);
		},
		remove(scope: StyleRuleScope, id: string) {
			write(scope, removeRule(read(scope), id));
		},
		move(scope: StyleRuleScope, id: string, direction: -1 | 1) {
			write(scope, moveRule(read(scope), id, direction));
		},
		switchScope(scope: StyleRuleScope, id: string) {
			transfer(id, scope === 'global' ? 'current' : 'global');
		},
	};
}

export type StyleRuleEditor<T extends { id: string }> = ReturnType<
	typeof createStyleRuleEditor<T>
>;
