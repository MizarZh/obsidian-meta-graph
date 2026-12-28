import { tick } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { createNodeStyleRule } from '@/ui/filter/filter-style-rules';
import {
	createStyleRuleEditor,
	initialStyleEditorState,
} from '@/ui/filter/style-rule-editor';

function fixture() {
	const rules = {
		global: [createNodeStyleRule('a')],
		current: [createNodeStyleRule('b')],
	};
	const events: string[] = [];
	const state = initialStyleEditorState();
	const editor = createStyleRuleEditor(state, {
		read: (scope) => rules[scope],
		write: (scope, next) => {
			events.push('write:' + scope);
			rules[scope] = next;
		},
		transfer: (id, scope) => {
			events.push('transfer:' + id + ':' + scope);
		},
		create: createNodeStyleRule,
	});
	return { editor, state, rules, events };
}

describe('style rule editor', () => {
	it('transfers before ordering and keeps the selected rule and source visible', () => {
		const { editor, state, rules, events } = fixture();
		editor.open('global:a', 'Picked note');
		state.ruleSectionsOpen.current = false;
		editor.drop('global:a', 'current', 'b', false);
		expect(events).toEqual(['transfer:a:current', 'write:current']);
		expect(rules.current.map((r) => r.id)).toEqual(['a', 'b']);
		expect(state.key).toBe('current:a');
		expect(state.sourceLabel).toBe('Picked note');
		expect(state.ruleSectionsOpen.current).toBe(true);
	});
	it('reads the latest rules on every edit and clears the source on manual add', () => {
		const { editor, state, rules } = fixture();
		editor.open('global:a', 'Picked note');
		editor.add('current');
		const id = rules.current[1]!.id;
		expect(state.key).toBe('current:' + id);
		expect(state.sourceLabel).toBeUndefined();
		editor.rename('current', id, ' New ');
		editor.patch('current', id, { size: 12 });
		editor.move('current', id, -1);
		expect(rules.current[0]).toMatchObject({ id, name: 'New', size: 12 });
		editor.remove('current', id);
		expect(rules.current).toEqual([createNodeStyleRule('b')]);
	});
	it('ignores repeated requests and cancels pending scroll on cleanup', async () => {
		const { editor, state } = fixture();
		const request = { key: 'Chart overrides' };
		const header = vi.fn<() => HTMLElement>();
		const expand = vi.fn();
		const cancel = editor.handleRequest(request, header, expand);
		expect(state.key).toBe('chart-override');
		cancel?.();
		editor.handleRequest(request, header, expand);
		await tick();
		expect(expand).toHaveBeenCalledOnce();
		expect(header).not.toHaveBeenCalled();
	});
});
