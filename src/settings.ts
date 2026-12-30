import { App, PluginSettingTab, Setting } from 'obsidian';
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

export class ListCheckerSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: ListCheckerPlugin,
	) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const settings = this.plugin.settings;
		const save = async () => {
			await this.plugin.saveSettings();
			this.plugin.refreshStatusBar();
		};

		new Setting(containerEl).setName('What to flag').setHeading();

		FLAGS.forEach(({ key, name, desc }) => {
			new Setting(containerEl)
				.setName(name)
				.setDesc(desc)
				.addToggle((toggle) =>
					toggle.setValue(settings[key]).onChange(async (value) => {
						settings[key] = value;
						await save();
					}),
				);
		});

		new Setting(containerEl).setName('Where to check').setHeading();

		new Setting(containerEl)
			.setName('Folders to skip')
			.setDesc('Comma-separated or one per line, such as "Templates". Notes in these folders and their subfolders are not checked.')
			.addTextArea((text) =>
				text.setValue(settings.excludedFolders).onChange(async (value) => {
					settings.excludedFolders = value;
					await save();
				}),
			);

		new Setting(containerEl).setName('Display').setHeading();

		new Setting(containerEl)
			.setName('Show count in the status bar')
			.setDesc('Show how many list problems the current note has. Click it to open the report for that note. Desktop only.')
			.addToggle((toggle) =>
				toggle.setValue(settings.showStatusBar).onChange(async (value) => {
					settings.showStatusBar = value;
					await save();
				}),
			);

		new Setting(containerEl).setName('Marked as fine').setHeading();

		new Setting(containerEl)
			.setName('List items marked as fine')
			.setDesc(
				settings.ignored.length === 0
					? 'None. Lines you mark as fine in the report are not listed again.'
					: `${plural(settings.ignored.length, 'line')} marked. They are not listed in the report.`,
			)
			.addButton((button) =>
				button
					.setButtonText('Forget all')
					.setDisabled(settings.ignored.length === 0)
					.onClick(async () => {
						settings.ignored = [];
						await save();
						this.display();
					}),
			);
	}
}
