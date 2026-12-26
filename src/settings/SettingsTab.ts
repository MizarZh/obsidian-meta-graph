import { App, PluginSettingTab, Setting } from 'obsidian';
import type KnowledgeWorkspacePlugin from '@/main';
import type { NodeOpenMode } from '@/core/types';
import type { LargeVaultMode } from '@/settings/settings';
import { normalizeNodeHoverMode } from '@/settings/settings';

export class KnowledgeWorkspaceSettingsTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: KnowledgeWorkspacePlugin,
	) {
		super(app, plugin);
	}

	display(): void {
		this.containerEl.empty();
		this.containerEl.classList.add('knowledge-workspace-settings-page');

		new Setting(this.containerEl).setName('Graph interaction').setHeading();
		new Setting(this.containerEl)
			.setName('Node hover')
			.setDesc(
				'In planar views, press the space bar while hovering to pin the local neighborhood.',
			)
			.addDropdown((dropdown) =>
				dropdown
					.addOption('emphasis', 'Highlight connections')
					.addOption('local', 'Show neighborhood')
					.setValue(this.plugin.settings.nodeHoverMode)
					.onChange(async (value) => {
						this.plugin.settings.nodeHoverMode =
							normalizeNodeHoverMode(value);
						await this.plugin.saveSettings();
					}),
			);
		new Setting(this.containerEl)
			.setName('Rearrange flowcharts after linking')
			.setDesc(
				'Recalculate the layout when you add a metadata link. Turn off to keep positions until the next refresh.',
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.relayoutFlowAfterConnection)
					.onChange(async (value) => {
						this.plugin.settings.relayoutFlowAfterConnection =
							value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(this.containerEl).setName('Notes').setHeading();
		new Setting(this.containerEl)
			.setName('Open notes in')
			.addDropdown((dropdown) =>
				dropdown
					.addOption('tab', 'New tab')
					.addOption('right-split', 'Right split')
					.setValue(this.plugin.settings.nodeOpenMode)
					.onChange(async (value) => {
						this.plugin.settings.nodeOpenMode =
							value as NodeOpenMode;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(this.containerEl)
			.setName('After creating a note')
			.addDropdown((dropdown) =>
				dropdown
					.addOption('stay', 'Stay on graph')
					.addOption('open', 'Open note')
					.setValue(
						this.plugin.settings.openTemplateNoteInNewTab
							? 'open'
							: 'stay',
					)
					.onChange(async (value) => {
						this.plugin.settings.openTemplateNoteInNewTab =
							value === 'open';
						await this.plugin.saveSettings();
					}),
			);

		new Setting(this.containerEl).setName('Performance').setHeading();
		new Setting(this.containerEl)
			.setName('Large vault mode')
			.setDesc(
				'Index and render in smaller batches. Auto starts at 5,000 Markdown files.',
			)
			.addDropdown((dropdown) =>
				dropdown
					.addOption('auto', 'Auto')
					.addOption('on', 'On')
					.addOption('off', 'Off')
					.setValue(this.plugin.settings.largeVaultMode)
					.onChange(async (value) => {
						this.plugin.settings.largeVaultMode =
							value as LargeVaultMode;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(this.containerEl).setName('Diagnostics').setHeading();
		new Setting(this.containerEl)
			.setName('Performance logs')
			.setDesc(
				'Log rendering summaries every five seconds while active. Summaries exclude note text and paths.',
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.performanceLogging)
					.onChange(async (value) => {
						this.plugin.settings.performanceLogging = value;
						await this.plugin.saveSettings();
					}),
			);
		new Setting(this.containerEl)
			.setName('Debug unresolved links')
			.setDesc('Log unresolved metadata links to the developer console.')
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.debug)
					.onChange(async (value) => {
						this.plugin.settings.debug = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(this.containerEl)
			.setName('Show debug button')
			.setDesc('Show a toolbar button that opens the graph debug panel.')
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.showDebugButton)
					.onChange(async (value) => {
						this.plugin.settings.showDebugButton = value;
						await this.plugin.saveSettings();
					}),
			);
	}
}
