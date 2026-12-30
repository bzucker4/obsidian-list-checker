/** Finding list problems across notes, and saving fixes into them. */
import type { App, TFile } from 'obsidian';
import { applyProblem, AuditOptions, auditLists, Problem, ProblemKind } from './lists';

export interface Finding extends Pick<Problem, 'kind' | 'key' | 'reasons' | 'repaired' | 'number' | 'expected' | 'sign' | 'expectedSign'> {
	/** Identifies the finding, for marking it as fine. */
	id: string;
	path: string;
	/** 1-based line number. */
	line: number;
	/** The line as written. */
	text: string;
	/** How many other lines the fix changes. */
	alsoChanged: number;
}

export interface ScanOptions extends AuditOptions {
	/** Findings the user marked as fine, by id. */
	ignored: ReadonlySet<string>;
}

/** The 0-based lines Obsidian's own index reads as list items in a note, or null when Obsidian has no index of the note yet. */
export type ListIndex = ReadonlySet<number> | null;

/** The id of a finding: the note and the line. */
export const findingId = (path: string, key: string) => [path, key].join('\u0001');

/** Whether Obsidian's index disagrees with the finding: it reads a "not an item" line as an item, or another kind's line as no item at all. */
function obsidianDisagrees(kind: ProblemKind, line: number, index: ListIndex): boolean {
	if (index === null) return false;
	return kind === 'not-an-item' ? index.has(line) : !index.has(line);
}

/** The list problems in one note's text, without the ones marked as fine or that Obsidian's index disagrees with. */
export function problemsIn(text: string, path: string, options: ScanOptions, index: ListIndex = null): Finding[] {
	return auditLists(text, options).flatMap(({ line, alsoChanged, ...problem }) => {
		const id = findingId(path, problem.key);
		if (options.ignored.has(id) || obsidianDisagrees(problem.kind, line.index, index)) return [];
		return [{ ...problem, id, path, line: line.index + 1, text: line.text, alsoChanged: alsoChanged.size }];
	});
}

/** The lines Obsidian's index reads as list items in a note. */
export function listIndexOf(app: App, file: TFile): ListIndex {
	const cache = app.metadataCache.getFileCache(file);
	if (cache === null) return null;
	return new Set((cache.listItems ?? []).map((item) => item.position.start.line));
}

/** Every list problem in the files, note by note. */
export async function collectFindings(app: App, files: readonly TFile[], options: ScanOptions): Promise<Finding[]> {
	const perFile = await Promise.all(files.map(async (file) => problemsIn(await app.vault.cachedRead(file), file.path, options, listIndexOf(app, file))));
	return perFile.flat().sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
}

/** fixed: saved. changed: the line changed since the check, so it was not saved. gone: the note no longer exists. */
export type FixOutcome = 'fixed' | 'changed' | 'gone';

/** Fixes always apply to every kind of problem, whatever the settings say should be listed. */
const EVERYTHING: AuditOptions = { flagNumbering: true, flagMixedBullets: true };

type Wanted = Pick<Finding, 'kind' | 'key' | 'text'>;

/** The finding's problem as the note is now. When an earlier copy of the same line was fixed, the copies left have new keys, so the last one stands in. */
function problemFor(problems: readonly Problem[], finding: Wanted): Problem | undefined {
	return problems.find((problem) => problem.key === finding.key) ?? problems.filter((problem) => problem.kind === finding.kind && problem.line.text === finding.text).at(-1);
}

/**
 * The new text of the note with each finding fixed, and which findings were fixed. A finding is skipped when its line is no longer there as it was found.
 * Fixes go from the bottom of the note up, so each fix leaves the lines above it as they were found.
 */
export function fixedText(text: string, findings: readonly Wanted[]): { text: string; fixed: Set<string> } {
	const problems = auditLists(text, EVERYTHING);
	const ordered = findings.map((finding) => ({ finding, line: problemFor(problems, finding)?.line.index ?? -1 })).sort((a, b) => b.line - a.line);
	const fixed = new Set<string>();
	let next = text;
	for (const { finding } of ordered) {
		const problem = problemFor(auditLists(next, EVERYTHING), finding);
		if (problem === undefined) continue;
		next = applyProblem(next, problem);
		fixed.add(finding.key);
	}
	return { text: next, fixed };
}

/** Read the note again, check each line is still as it was found, and save the fixes. Returns each finding's outcome by key. */
export async function applyFixes(app: App, path: string, findings: readonly Wanted[]): Promise<Map<string, FixOutcome>> {
	const file = app.vault.getFileByPath(path);
	if (file === null) return new Map<string, FixOutcome>(findings.map((finding) => [finding.key, 'gone']));
	const result = { fixed: new Set<string>() };
	await app.vault.process(file, (text) => {
		const next = fixedText(text, findings);
		result.fixed = next.fixed;
		return next.text;
	});
	return new Map<string, FixOutcome>(findings.map((finding) => [finding.key, result.fixed.has(finding.key) ? 'fixed' : 'changed']));
}
