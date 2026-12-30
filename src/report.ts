import { App, Modal, Notice, TFile } from 'obsidian';
import { applyFixes, collectFindings, Finding, FixOutcome } from './scan';
import { ProblemKind, Reason } from './lists';
import type ListCheckerPlugin from './main';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** How much of a line to show. */
const SHOWN_CHARS = 120;
/** Code points are shown as four hex digits or more. */
const HEX_DIGITS = 4;
const HEX = 16;

const shorten = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

// A character that looks like a space but isn't one: matches a non-breaking space and a tab, rejects " ".
// https://regex101.com/?regex=%5B%5Cu00a0%5Cu1680%5Cu2000-%5Cu200b%5Cu202f%5Cu205f%5Cu3000%5Cufeff%5Ct%5D&flags=gu&testString=a%C2%A0b
const INVISIBLE = /[\u00a0\u1680\u2000-\u200b\u202f\u205f\u3000\ufeff\t]/gu;

const codePoint = (char: string) => `U+${(char.codePointAt(0) ?? 0).toString(HEX).toUpperCase().padStart(HEX_DIGITS, '0')}`;

/** The line with invisible characters written out, so the report shows what is really there. */
const visible = (text: string) => text.replace(INVISIBLE, (char) => `‹${codePoint(char)}›`);

/** Why the line is not a list item, in a few words. */
const REASONS: Record<Reason, string> = {
	'no-space': 'there is no space after the bullet sign or number',
	'odd-bullet': 'it starts with a pasted bullet character instead of "-"',
	'odd-space': 'the space after the bullet sign or number is a non-breaking or other unusual space, not a plain one',
};

/** What else a fix changes: the later items of the same list. */
const alsoText = (finding: Finding) => (finding.alsoChanged === 0 ? '' : ` It also changes ${plural(finding.alsoChanged, 'more line')} in this list.`);

interface Group {
	kind: ProblemKind;
	title: string;
	hint: string;
	describe: (finding: Finding) => string;
}

const GROUPS: readonly Group[] = [
	{
		kind: 'not-an-item',
		title: 'Lines that look like list items but are not',
		hint: 'A list item is a bullet sign or a number, a space and the text: "- Milk" or "1. Milk". Obsidian shows these lines as plain text, and can run them together into one paragraph.',
		describe: (finding) => `Not read as a list item, because ${finding.reasons.map((reason) => REASONS[reason]).join(' and ')}.`,
	},
	{
		kind: 'numbering',
		title: 'Numbered lists that are out of order',
		hint: 'Reading view counts up from the first number and ignores the others, so it shows other numbers than the ones you see while editing. The fix writes the numbers reading view shows.',
		describe: (finding) => `This item says ${finding.number ?? 0}, but it is number ${finding.expected ?? 0} in its list.${alsoText(finding)}`,
	},
	{
		kind: 'mixed-bullets',
		title: 'Lists split by mixed bullet signs',
		hint: 'A new bullet sign starts a new list, so these lists are split in two where the sign changes. The fix uses the sign the list starts with.',
		describe: (finding) => `This item uses "${finding.sign ?? ''}", but its list starts with "${finding.expectedSign ?? ''}".${alsoText(finding)}`,
	},
];

/** How many findings each group shows before a "Show more" button, so huge vaults stay quick. */
const PAGE_SIZE = 50;

interface Row {
	row: HTMLElement;
	note: HTMLElement;
}

const OUTCOME_MESSAGES: Record<FixOutcome, (finding: Finding) => string> = {
	fixed: () => 'Fixed.',
	changed: () => 'Nothing was saved, because this line changed since the check. Run the check again to see it as it is now.',
	gone: (finding) => `${finding.path} no longer exists.`,
};

/** Scans the notes and lists list problems, with a way to fix each one. */
export class ListReportModal extends Modal {
	/** The rows on screen, by finding id. */
	private readonly rows = new Map<string, Row>();
	/** What became of the findings that were fixed or marked as fine, by id, for rows shown later. */
	private readonly finished = new Map<string, string>();

	constructor(
		app: App,
		private readonly plugin: ListCheckerPlugin,
		private readonly files: readonly TFile[],
		private readonly scopeLabel: string,
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('list-checker-modal');
		this.setTitle(`Lists in ${this.scopeLabel}`);
		void this.run();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private async run(): Promise<void> {
		const status = this.contentEl.createDiv({ cls: 'list-checker-summary', text: 'Checking lists…' });
		try {
			const findings = await collectFindings(this.app, this.files, this.plugin.scanOptions());
			if (!this.modalEl.isConnected) return;
			const notes = new Set(findings.map((finding) => finding.path)).size;
			status.setText(
				findings.length === 0
					? `No list problems in ${plural(this.files.length, 'note')}.`
					: `${plural(findings.length, 'list problem')} in ${plural(notes, 'note')}, out of ${plural(this.files.length, 'note')} checked.`,
			);
			GROUPS.forEach((group) => this.renderGroup(group, findings.filter((finding) => finding.kind === group.kind)));
		} catch (error) {
			console.error('List Checker: the check failed', error);
			status.setText(`The check failed: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	private renderGroup(group: Group, findings: readonly Finding[]): void {
		if (findings.length === 0) return;
		const section = this.contentEl.createDiv({ cls: 'list-checker-group' });
		section.createEl('h3', { text: `${group.title} (${findings.length})` });
		section.createEl('p', { cls: 'setting-item-description', text: group.hint });
		const all = section.createDiv({ cls: 'list-checker-controls' });
		const allNote = section.createDiv({ cls: 'list-checker-note' });
		if (findings.length > 1) {
			const fixAll = all.createEl('button', { text: `Fix all ${findings.length}`, cls: 'mod-cta' });
			fixAll.addEventListener('click', () => {
				fixAll.disabled = true;
				void this.fixAll(findings, all, allNote);
			});
		}
		this.renderPage(section.createDiv(), group, findings, 0);
	}

	private renderPage(list: HTMLElement, group: Group, findings: readonly Finding[], from: number): void {
		findings.slice(from, from + PAGE_SIZE).forEach((finding) => this.renderFinding(list, group, finding));
		const rest = findings.length - from - PAGE_SIZE;
		if (rest <= 0) return;
		const more = list.createEl('button', { text: `Show ${Math.min(rest, PAGE_SIZE)} more`, cls: 'list-checker-more' });
		more.addEventListener('click', () => {
			more.remove();
			this.renderPage(list, group, findings, from + PAGE_SIZE);
		});
	}

	private renderFinding(parent: HTMLElement, group: Group, finding: Finding): void {
		const row = parent.createDiv({ cls: 'list-checker-row' });

		const head = row.createDiv({ cls: 'list-checker-row-head' });
		const link = head.createEl('a', { text: `${finding.path}, line ${finding.line}`, cls: 'internal-link' });
		link.addEventListener('click', (event) => {
			event.preventDefault();
			void this.openPlace(finding.path, finding.line);
		});

		const lines = row.createDiv({ cls: 'list-checker-lines' });
		const before = lines.createDiv({ cls: 'list-checker-quote' });
		before.createSpan({ cls: 'list-checker-label', text: 'Now' });
		before.createSpan({ cls: 'list-checker-code', text: shorten(visible(finding.text), SHOWN_CHARS) });
		const after = lines.createDiv({ cls: 'list-checker-quote list-checker-after' });
		after.createSpan({ cls: 'list-checker-label', text: 'Fixed' });
		after.createSpan({ cls: 'list-checker-code', text: shorten(visible(finding.repaired), SHOWN_CHARS) });

		row.createDiv({ cls: 'list-checker-muted list-checker-description', text: group.describe(finding) });

		const note = row.createDiv({ cls: 'list-checker-note' });
		this.rows.set(finding.id, { row, note });
		const done = this.finished.get(finding.id);
		if (done !== undefined) {
			this.finish({ row, note }, done);
			return;
		}

		const controls = row.createDiv({ cls: 'list-checker-controls' });
		const fix = controls.createEl('button', { text: 'Fix', cls: 'mod-cta' });
		fix.addEventListener('click', () => {
			fix.disabled = true;
			void this.fixOne(finding, note);
		});
		const fine = controls.createEl('button', { text: 'Mark as fine' });
		fine.addEventListener('click', () => {
			fine.disabled = true;
			void this.markFine(finding);
		});
	}

	private finish(row: Row, message: string): void {
		row.row.addClass('list-checker-done');
		row.row.querySelectorAll('.list-checker-controls').forEach((el) => el.remove());
		row.note.setText(message);
	}

	/** Record what became of a finding, and show it on its row if the row is on screen. */
	private settle(finding: Finding, message: string): void {
		this.finished.set(finding.id, message);
		const row = this.rows.get(finding.id);
		if (row !== undefined) this.finish(row, message);
	}

	/** Save fixes note by note, so each note is read and written once. */
	private async save(findings: readonly Finding[]): Promise<FixOutcome[]> {
		const byPath = findings.reduce((groups, finding) => groups.set(finding.path, [...(groups.get(finding.path) ?? []), finding]), new Map<string, Finding[]>());
		const perNote = await Promise.all(
			Array.from(byPath.entries()).map(async ([path, inNote]) => {
				const outcomes = await applyFixes(this.app, path, inNote);
				return inNote.map((finding) => {
					const outcome = outcomes.get(finding.key) ?? 'changed';
					this.settle(finding, OUTCOME_MESSAGES[outcome](finding));
					return outcome;
				});
			}),
		);
		this.plugin.refreshStatusBar();
		return perNote.flat();
	}

	private async fixOne(finding: Finding, note: HTMLElement): Promise<void> {
		try {
			await this.save([finding]);
		} catch (error) {
			console.error('List Checker: could not save the fix', error);
			note.setText(`Could not save the fix: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	private async fixAll(findings: readonly Finding[], controls: HTMLElement, note: HTMLElement): Promise<void> {
		const open = findings.filter((finding) => !this.finished.has(finding.id));
		try {
			const outcomes = await this.save(open);
			controls.remove();
			const fixed = outcomes.filter((outcome) => outcome === 'fixed').length;
			const skipped = outcomes.length - fixed;
			note.setText(skipped === 0 ? `Fixed ${plural(fixed, 'problem')}.` : `Fixed ${plural(fixed, 'problem')}. ${plural(skipped, 'problem')} changed since the check or no longer exist, so nothing was saved for them.`);
		} catch (error) {
			console.error('List Checker: could not save the fixes', error);
			note.setText(`Could not save the fixes: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	private async markFine(finding: Finding): Promise<void> {
		await this.plugin.markFine(finding.id);
		this.settle(finding, 'Marked as fine. It will not be listed again. You can undo this in settings.');
	}

	private async openPlace(path: string, line: number): Promise<void> {
		const file = this.app.vault.getFileByPath(path);
		if (file === null) {
			new Notice(`${path} no longer exists.`);
			return;
		}
		this.close();
		await this.app.workspace.getLeaf(false).openFile(file, { eState: { line: line - 1 } });
	}
}
