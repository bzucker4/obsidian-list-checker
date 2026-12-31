import { App, PluginSettingTab, Setting } from 'obsidian';
import type { SettingDefinitionControl, SettingDefinitionItem, SettingDefinitionRender } from 'obsidian';
import type ListCheckerPlugin from './main';

export interface ListCheckerSettings {
	/** List numbered lists whose numbers are out of order. */
	flagNumbering: boolean;
	/** List items whose bullet sign differs from the item before them, which splits the list. */
	flagMixedBullets: boolean;
	/** Comma- or line-separated folders whose notes are not checked. */
	excludedFolders: string;
	/** Show how many list problems the current note has, in the status bar. */
	showStatusBar: boolean;
	/** Findings the user marked as fine, by id. */
	ignored: string[];
}

export const DEFAULT_SETTINGS: ListCheckerSettings = {
	flagNumbering: true,
	flagMixedBullets: true,
	excludedFolders: '',
	showStatusBar: true,
	ignored: [],
};

// A comma or line break between items in a list setting: matches "," and "\n", rejects ";".
// https://regex101.com/?regex=%5B%2C%5Cn%5D&flags=g&testString=Templates%2C%20Archive%0AInbox
const LIST_SEPARATOR = /[,\n]/;
// Slashes at the start or end of a folder path: matches both "/" in "/Templates/", rejects the "/" in "a/b".
// https://regex101.com/?regex=%5E%5C%2F%2B%7C%5C%2F%2B%24&flags=g&testString=%2FTemplates%2F
const EDGE_SLASHES = /^\/+|\/+$/g;

/** Items of a comma- or line-separated setting, trimmed, without empty ones. */
export const splitList = (value: string) =>
	value
		.split(LIST_SEPARATOR)
		.map((item) => item.trim())
		.filter((item) => item !== '');

/** Folders to skip, lowercase, without leading or trailing slashes. */
export const excludedFolders = (settings: ListCheckerSettings) => splitList(settings.excludedFolders).map((folder) => folder.toLowerCase().replace(EDGE_SLASHES, ''));

/** Whether a note's path is inside one of the folders. Folder names compare without case. */
export function isInFolders(path: string, folders: readonly string[]): boolean {
	const lower = path.toLowerCase();
	return folders.some((folder) => folder !== '' && lower.startsWith(`${folder}/`));
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

type Flag = 'flagNumbering' | 'flagMixedBullets';

/** The "What to flag" toggles, in the order they show. */
const FLAGS: readonly { key: Flag; name: string; desc: string }[] = [
	{
		key: 'flagNumbering',
		name: 'Flag numbered lists that are out of order',
		desc: 'List numbered lists like 1, 2, 2, 5. Lists that start at another number, lists where every number is the same and countdowns are never listed.',
	},
	{
		key: 'flagMixedBullets',
		name: 'Flag lists split by mixed bullet signs',
		desc: 'List items that use another bullet sign than the items right above them, like "*" after "-". Turn this off if you switch signs on purpose to start a new list.',
	},
];

/** A titled part of the settings tab. */
interface Section {
	type: 'group';
	heading: string;
	items: (SettingDefinitionControl<keyof ListCheckerSettings> | (SettingDefinitionRender & { render: (setting: Setting) => void }))[];
}

export class ListCheckerSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: ListCheckerPlugin,
	) {
		super(app, plugin);
	}

	/** The settings, for Obsidian 1.13 and later, which draws them and includes them in its settings search. */
	getSettingDefinitions(): SettingDefinitionItem[] {
		return this.sections();
	}

	getControlValue(key: string): unknown {
		return this.plugin.settings[key as keyof ListCheckerSettings];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		Object.assign(this.plugin.settings, { [key]: value });
		await this.save();
	}

	/** Obsidian before 1.13 calls this instead, so it draws the same settings itself. */
	display(): void {
		this.containerEl.empty();
		this.sections().forEach((section) => {
			new Setting(this.containerEl).setName(section.heading).setHeading();
			section.items.forEach((item) => {
				const setting = new Setting(this.containerEl).setName(item.name);
				if (item.desc !== undefined) setting.setDesc(item.desc);
				if (item.render !== undefined) {
					item.render(setting);
					return;
				}
				const { key, type } = item.control;
				const value = this.getControlValue(key);
				if (type === 'toggle') setting.addToggle((toggle) => toggle.setValue(value === true).onChange((next) => this.setControlValue(key, next)));
				if (type === 'textarea') setting.addTextArea((area) => area.setValue(typeof value === 'string' ? value : '').onChange((next) => this.setControlValue(key, next)));
			});
		});
	}

	private async save(): Promise<void> {
		await this.plugin.saveSettings();
		this.plugin.refreshStatusBar();
	}

	private sections(): Section[] {
		return [
			{
				type: 'group',
				heading: 'What to flag',
				items: FLAGS.map(({ key, name, desc }) => ({ name, desc, control: { type: 'toggle', key } })),
			},
			{
				type: 'group',
				heading: 'Where to check',
				items: [
					{
						name: 'Folders to skip',
						desc: 'Comma-separated or one per line, such as "Templates". Notes in these folders and their subfolders are not checked.',
						control: { type: 'textarea', key: 'excludedFolders' },
					},
				],
			},
			{
				type: 'group',
				heading: 'Display',
				items: [
					{
						name: 'Show count in the status bar',
						desc: 'Show how many list problems the current note has. Click it to open the report for that note. Desktop only.',
						control: { type: 'toggle', key: 'showStatusBar' },
					},
				],
			},
			{
				type: 'group',
				heading: 'Marked as fine',
				items: [{ name: 'List items marked as fine', render: (setting) => this.renderIgnored(setting) }],
			},
		];
	}

	/** How many lines are marked as fine, with a button to forget them. */
	private renderIgnored(setting: Setting): void {
		const count = () => this.plugin.settings.ignored.length;
		const describe = () =>
			setting.setDesc(count() === 0 ? 'None. Lines you mark as fine in the report are not listed again.' : `${plural(count(), 'line')} marked. They are not listed in the report.`);
		describe();
		setting.addButton((button) =>
			button
				.setButtonText('Forget all')
				.setDisabled(count() === 0)
				.onClick(async () => {
					this.plugin.settings.ignored = [];
					await this.save();
					describe();
					button.setDisabled(true);
				}),
		);
	}
}
