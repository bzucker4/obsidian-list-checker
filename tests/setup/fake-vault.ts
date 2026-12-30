import type { App, TFile as ObsidianFile } from 'obsidian';
import { TFile } from './obsidian-stub';

/** What Obsidian's index records for a note: the 0-based lines it reads as list items. */
export interface FakeCache {
	listItems?: number[];
}

/**
 * A tiny in-memory vault with just the parts of the API the checker uses.
 * Notes with no entry in `index` have no index in Obsidian yet.
 */
export function fakeVault(initial: Record<string, string>, index: Record<string, FakeCache> = {}) {
	const contents: Record<string, string> = { ...initial };
	const files = new Map(Object.keys(contents).map((path) => [path, new TFile(path)]));

	const app = {
		vault: {
			getMarkdownFiles: () => Array.from(files.values()).filter((file) => file.extension === 'md'),
			getFileByPath: (path: string) => files.get(path) ?? null,
			cachedRead: async (file: TFile) => contents[file.path] ?? '',
			process: async (file: TFile, change: (text: string) => string) => {
				const next = change(contents[file.path] ?? '');
				contents[file.path] = next;
				return next;
			},
		},
		metadataCache: {
			getFileCache: (file: TFile) => {
				const cache = index[file.path];
				if (cache === undefined) return null;
				return {
					listItems: cache.listItems?.map((line) => ({ position: { start: { line } } })),
				};
			},
		},
	};

	return { app: app as unknown as App, contents, notes: Array.from(files.values()).filter((file) => file.extension === 'md') as unknown as ObsidianFile[] };
}
