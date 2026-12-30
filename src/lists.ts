/** Finding list items Obsidian can't read, numbers out of order and lists split in two. Pure functions with no Obsidian APIs. */
import { BLANK, columnsOf, INDENT, NoteLine, readLines, splitMarkers, textLines } from './reader';

/** Why a line that looks like a list item is not read as one. */
export type Reason =
	/** "-Milk": no space after the bullet sign or number. */
	| 'no-space'
	/** "• Milk": a bullet character pasted from another app. */
	| 'odd-bullet'
	/** "- Milk" with a non-breaking or other unusual space after the sign. */
	| 'odd-space';

/** not-an-item: Obsidian reads the line as text. numbering: a number is out of order. mixed-bullets: another bullet sign splits the list. */
export type ProblemKind = 'not-an-item' | 'numbering' | 'mixed-bullets';

export interface Problem {
	kind: ProblemKind;
	/** Identifies the line in its note: its kind, its text, and which copy of that text it is. */
	key: string;
	/** The line, or for a problem with a whole list, the first wrong item. */
	line: NoteLine;
	reasons: Reason[];
	/** The line once fixed. */
	repaired: string;
	/** The other lines the fix changes, by 0-based index. */
	alsoChanged: ReadonlyMap<number, string>;
	/** The number as written, and the one it should be. */
	number?: number;
	expected?: number;
	/** The bullet sign as written, and the one its list starts with. */
	sign?: string;
	expectedSign?: string;
}

export interface AuditOptions {
	flagNumbering: boolean;
	flagMixedBullets: boolean;
}

/** An item indented at least this many columns more than another sits under it. */
const NEST_COLUMNS = 2;

// A list item: matches "- a", "  1. a" and "-", rejects "-a". Groups: indent, sign or number, delimiter, space, text.
const ITEM = /^([ \t]*)(?:([-*+])|(\d{1,9})([.)]))(?:([ \t]+)(.*))?$/;
// A bullet character from another app, then the text: matches "• Milk" and "◦Milk", rejects "a • b" and "•".
const PASTED_BULLET = /^([ \t]*)[•◦▪‣●○⁃∙][ \t\u00a0\u1680\u2000-\u200b\u202f\u205f\u3000\ufeff]*(\S.*)$/u;
// A sign or number followed by at least one unusual space: matches "-\u00a0Milk", rejects "- Milk".
const ODD_SPACE = /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]*[\u00a0\u1680\u2000-\u200b\u202f\u205f\u3000\ufeff][ \t\u00a0\u1680\u2000-\u200b\u202f\u205f\u3000\ufeff]*(\S.*)$/u;
// A sign or number with text right after it: matches "-Milk", "1.Milk" and "-[[Note]]", rejects "-5" and "--flag".
const NO_SPACE = /^([ \t]*)([-*+]|\d{1,9}[.)])((?:\p{L}|\p{Extended_Pictographic}|\[\[).*)$/u;
// What a command line option looks like: matches "-v verbose" and "-rf", rejects "-Milk" and "-eggs".
const OPTION = /^[A-Za-z]{1,2}(?:[\s,=]|$)/;
// The rest of a label like "1.a." after its first dot: matches "a. Setup" and "b)", rejects "Setup".
const SUB_LABEL = /^\p{L}[.)]/u;
// A horizontal rule: matches "---" and "* * *", rejects "- a".
const RULE = /^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
// An ATX heading, which ends the text of a list item: matches "## Setup", rejects "#tag".
const HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
// The digits of a numbered item, after its indent: matches "12" in "  12. a".
const DIGITS = /^([ \t]*)\d+/;
// The sign of a bullet item, after its indent: matches "*" in "  * a".
const SIGN = /^([ \t]*)[-*+]/;

type Judged = Pick<Problem, 'reasons' | 'repaired'>;

const isItem = (text: string) => ITEM.test(text) && !RULE.test(text);

/** A line with no space after its sign or number, written as an item. Null when it looks like something else: bold text, a command option, a number. */
function judgeNoSpace(text: string): Judged | null {
	const match = NO_SPACE.exec(text);
	if (match === null) return null;
	const [, indent = '', marker = '', rest = ''] = match;
	if (marker === '*' && rest.includes('*')) return null;
	if (marker === '-' && OPTION.test(rest)) return null;
	if (SUB_LABEL.test(rest)) return null;
	return { reasons: ['no-space'], repaired: `${indent}${marker} ${rest}` };
}

/**
 * Why a line is not read as a list item, and the line written as one, or null when it is fine or not meant as one.
 * A missing space only counts next to another item, since "-Anna" on its own is more likely a signature.
 */
export function judgeLine(text: string, neighbours: readonly string[]): Judged | null {
	if (ITEM.test(text) || RULE.test(text)) return null;
	const pasted = PASTED_BULLET.exec(text);
	if (pasted !== null) return { reasons: ['odd-bullet'], repaired: `${pasted[1] ?? ''}- ${pasted[2] ?? ''}` };
	const odd = ODD_SPACE.exec(text);
	if (odd !== null) return { reasons: ['odd-space'], repaired: `${odd[1] ?? ''}${odd[2] ?? ''} ${odd[3] ?? ''}` };
	const judged = judgeNoSpace(text);
	const inList = neighbours.some((other) => isItem(other) || judgeNoSpace(other) !== null || PASTED_BULLET.test(other) || ODD_SPACE.test(other));
	return inList ? judged : null;
}

interface Item {
	line: NoteLine;
	/** The bullet sign, or "." or ")" for a numbered item. */
	sign: string;
	/** Null for a bullet. */
	number: number | null;
	/** Whether Obsidian doesn't read the line as an item yet. It keeps its place in the list, but only its own problem is listed. */
	broken: boolean;
}

interface List {
	indent: number;
	items: Item[];
}

function readItem(line: NoteLine, text: string, broken: boolean): { indent: number; item: Item } | null {
	const match = ITEM.exec(text);
	if (match === null || RULE.test(text)) return null;
	const [, indent = '', bullet, digits, delimiter = ''] = match;
	return { indent: columnsOf(indent), item: { line, broken, sign: bullet ?? delimiter, number: digits === undefined ? null : Number(digits) } };
}

/** Whether an item carries on the list, rather than starting a new one. A number 1 after a higher number starts again. */
function continues(list: List, item: Item, afterBlank: boolean): boolean {
	const last = list.items.at(-1);
	if (last === undefined || (last.number === null) !== (item.number === null)) return false;
	if (item.number === null || last.number === null) return item.sign === last.sign || !afterBlank;
	return item.sign === last.sign && !(item.number === 1 && last.number > 1);
}

/** Every list in the note, nested ones on their own, with lines that are not read as items yet in their place. */
function findLists(all: readonly NoteLine[], text: ReadonlySet<number>, repaired: ReadonlyMap<number, string>): List[] {
	const lists: List[] = [];
	/** The lists the current line can belong to, innermost last. */
	let open: List[] = [];
	let afterBlank = true;
	let afterOpaque = false;
	for (const line of all) {
		const isText = text.has(line.index);
		const fixed = repaired.get(line.index);
		const content = fixed ?? line.text;
		const quoted = splitMarkers(content).depth > 0;
		const indent = columnsOf(INDENT.exec(content)?.[0] ?? '');
		const found = isText && !quoted ? readItem(line, content, fixed !== undefined) : null;
		if (found !== null) {
			open = open.filter((list) => list.indent < found.indent + NEST_COLUMNS);
			const list = open.at(-1);
			const nested = list === undefined || found.indent >= list.indent + NEST_COLUMNS;
			if (!nested && continues(list, found.item, afterBlank)) {
				list.items.push(found.item);
			} else {
				const next: List = { indent: found.indent, items: [found.item] };
				lists.push(next);
				open = [...(nested ? open : open.slice(0, -1)), next];
			}
		} else if (isText && BLANK.test(content)) {
			afterBlank = true;
			afterOpaque = false;
			continue;
		} else if (isText ? afterBlank || quoted || HEADING.test(content) || RULE.test(content) : !afterOpaque) {
			// Text after a blank line, or a code block, only stays in the list when it is indented under an item.
			open = open.filter((list) => indent >= list.indent + NEST_COLUMNS);
		}
		afterBlank = false;
		afterOpaque = !isText;
	}
	return lists;
}

type Unkeyed = Omit<Problem, 'key'>;

/**
 * The lines to change when an item's number gets longer or shorter: the item itself, and the lines under it.
 * Lines indented with spaces move along when the number gets longer, so they stay under the item.
 */
function renumber(all: readonly NoteLine[], item: Item, number: number, nextLine: number): [number, string][] {
	const own: [number, string] = [item.line.index, item.line.text.replace(DIGITS, `$1${number}`)];
	const grown = String(number).length - (DIGITS.exec(item.line.text)?.[0].trim().length ?? 0);
	if (grown <= 0) return [own];
	const itemIndent = columnsOf(INDENT.exec(item.line.text)?.[0] ?? '');
	const under = all.slice(item.line.index + 1, nextLine);
	const end = under.findIndex((line) => !BLANK.test(line.text) && columnsOf(INDENT.exec(line.text)?.[0] ?? '') < itemIndent + NEST_COLUMNS);
	const moved = (end === -1 ? under : under.slice(0, end)).filter((line) => !BLANK.test(line.text) && !(INDENT.exec(line.text)?.[0] ?? '').includes('\t'));
	return [own, ...moved.map((line): [number, string] => [line.index, `${' '.repeat(grown)}${line.text}`])];
}

/** A numbered list whose numbers don't count up, unless they are all the same or count down, which people do on purpose. */
function numberingProblem(all: readonly NoteLine[], list: List): Unkeyed[] {
	const numbers = list.items.map((item) => item.number ?? 0);
	const [first = 0] = numbers;
	const steps = numbers.slice(1).map((number, index) => number - (numbers[index] ?? 0));
	if (list.items[0]?.number === null || steps.every((step) => step === 0) || steps.every((step) => step === -1)) return [];
	const wrong = list.items.flatMap((item, index) => (item.broken || item.number === first + index ? [] : [{ item, expected: first + index, next: list.items[index + 1]?.line.index ?? all.length }]));
	const [head] = wrong;
	if (head === undefined) return [];
	const changes = new Map(wrong.flatMap(({ item, expected, next }) => renumber(all, item, expected, next)));
	const { line, number } = head.item;
	const repaired = changes.get(line.index) ?? line.text;
	changes.delete(line.index);
	return [{ kind: 'numbering', line, reasons: [], repaired, alsoChanged: changes, number: number ?? 0, expected: head.expected }];
}

/** A bullet list whose sign changes partway. */
function mixedProblem(list: List): Unkeyed[] {
	const first = list.items[0];
	if (first === undefined || first.number !== null) return [];
	const change = (item: Item) => item.line.text.replace(SIGN, `$1${first.sign}`);
	const wrong = list.items.filter((item) => !item.broken && item.sign !== first.sign && !RULE.test(change(item)));
	const [head, ...rest] = wrong;
	if (head === undefined) return [];
	return [{ kind: 'mixed-bullets', line: head.line, reasons: [], repaired: change(head), alsoChanged: new Map(rest.map((item) => [item.line.index, change(item)])), sign: head.sign, expectedSign: first.sign }];
}

/** Every list problem in a note, in line order. */
export function auditLists(text: string, options: AuditOptions): Problem[] {
	const all = readLines(text);
	const lines = textLines(text);
	const indexes = new Set(lines.map((line) => line.index));
	const neighboursOf = (index: number) => [index - 1, index + 1].flatMap((near) => (indexes.has(near) ? [all[near]?.text ?? ''] : []));
	const notItems = lines.flatMap((line): Unkeyed[] => {
		const judged = splitMarkers(line.text).depth > 0 ? null : judgeLine(line.text, neighboursOf(line.index));
		return judged === null ? [] : [{ kind: 'not-an-item', line, ...judged, alsoChanged: new Map<number, string>() }];
	});
	const lists = findLists(all, indexes, new Map(notItems.map((problem) => [problem.line.index, problem.repaired])));
	const found = [
		...notItems,
		...(options.flagNumbering ? lists.flatMap((list) => numberingProblem(all, list)) : []),
		...(options.flagMixedBullets ? lists.flatMap(mixedProblem) : []),
	].sort((a, b) => a.line.index - b.line.index);
	const seen = new Map<string, number>();
	return found.map((problem) => {
		const id = `${problem.kind}\u0001${problem.line.text}`;
		const copy = seen.get(id) ?? 0;
		seen.set(id, copy + 1);
		return { ...problem, key: `${id}\u0001${copy}` };
	});
}

/** The note's text with one problem fixed. Windows line breaks are kept. */
export function applyProblem(text: string, problem: Pick<Problem, 'line' | 'repaired' | 'alsoChanged'>): string {
	const changes = new Map(problem.alsoChanged).set(problem.line.index, problem.repaired);
	return text
		.split('\n')
		.map((raw, index) => {
			const change = changes.get(index);
			return change === undefined ? raw : `${change}${raw.endsWith('\r') ? '\r' : ''}`;
		})
		.join('\n');
}
