import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { App } from 'obsidian';
import type ListCheckerPlugin from '../src/main';
import { DEFAULT_SETTINGS, ListCheckerSettingTab } from '../src/settings';
import { FakeContainer, Setting } from './setup/obsidian-stub';

function setUp(ignored: string[] = []) {
	const calls = { saved: 0, refreshed: 0 };
	const plugin = {
		settings: { ...DEFAULT_SETTINGS, ignored },
		saveSettings: async () => void (calls.saved += 1),
		refreshStatusBar: () => void (calls.refreshed += 1),
	};
	const tab = new ListCheckerSettingTab({} as App, plugin as unknown as ListCheckerPlugin);
	return { calls, plugin, tab, container: tab.containerEl as unknown as FakeContainer };
}

const named = (settings: readonly Setting[], name: string) => {
	const found = settings.find((setting) => setting.name === name);
	assert.ok(found?.control, name);
	return { setting: found, control: found.control };
};

test('gives Obsidian every setting in its definitions, for the settings search', () => {
	const { tab } = setUp();
	const keys = tab.getSettingDefinitions().flatMap((group) => ('items' in group ? (group.items ?? []) : [])).flatMap((item) => ('control' in item && item.control !== undefined ? [item.control.key] : []));
	assert.deepEqual([...keys, 'ignored'].sort(), Object.keys(DEFAULT_SETTINGS).sort());
	keys.forEach((key) => assert.equal(tab.getControlValue(key), DEFAULT_SETTINGS[key as keyof typeof DEFAULT_SETTINGS]));
});

test('saves a changed setting and refreshes the status bar', async () => {
	const { tab, plugin, calls } = setUp();
	await tab.setControlValue('flagNumbering', false);
	assert.equal(plugin.settings.flagNumbering, false);
	assert.deepEqual(calls, { saved: 1, refreshed: 1 });
	assert.equal(DEFAULT_SETTINGS.flagNumbering, true);
});

test('draws the same settings itself on Obsidian before 1.13', async () => {
	const { tab, container, plugin, calls } = setUp();
	tab.display();
	tab.display();
	const names = tab.getSettingDefinitions().flatMap((group) => ('items' in group && 'heading' in group ? [group.heading, ...(group.items ?? []).map((item) => item.name)] : []));
	assert.deepEqual(container.settings.map((setting) => setting.name), names);
	const { control } = named(container.settings, 'Folders to skip');
	assert.equal(control.value, '');
	await control.run('Templates');
	assert.equal(plugin.settings.excludedFolders, 'Templates');
	assert.equal(named(container.settings, 'Show count in the status bar').control.value, true);
	assert.equal(calls.saved, 1);
});

test('forgets the lines marked as fine and updates the row', async () => {
	const { tab, container, plugin } = setUp(['a', 'b']);
	tab.display();
	const { setting, control } = named(container.settings, 'List items marked as fine');
	assert.match(setting.desc, /^2 lines marked/);
	assert.equal(control.disabled, false);
	await control.run(undefined);
	assert.deepEqual(plugin.settings.ignored, []);
	assert.match(setting.desc, /^None/);
	assert.equal(control.disabled, true);
});
