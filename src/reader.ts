/** Reading a note line by line: which lines are ordinary text, and which are properties, code, comments or math. No Obsidian APIs. */

/** One line of a note. */
export interface NoteLine {
	/** 0-based line index. */
	index: number;
	/** The line as written, without the carriage return of a Windows line break. */
	text: string;
}

/** Columns a tab moves to the next multiple of. */
const TAB_WIDTH = 4;
/** A line indented this many columns after a blank line, outside a list, is an indented code block. */
const CODE_INDENT = 4;
/** A closing fence may be indented this many columns more than the opening one, and no more. */
const CLOSER_SLACK = 3;
/** Fences need at least this many backticks or tildes. */
const MIN_FENCE = 3;
/** Comment and math marks come in pairs. */
const TOGGLE_PARITY = 2;
// The start of a list item: matches "- a", "  1. a" and "*\ta", rejects "-a" and "**bold**".
// https://regex101.com/?regex=%5E%5B%20%5Ct%5D%2A%28%3F%3A%5B-%2A%2B%5D%7C%5Cd%7B1%2C9%7D%5B.%29%5D%29%28%3F%3A%5B%20%5Ct%5D%7C%24%29&testString=%20%201.%20a
const LIST_ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
// A fence-like line: matches "```js", "  ~~~~" and "```js`x", rejects "``x" and "text ```".
// https://regex101.com/?regex=%5E%28%5B%20%5Ct%5D%2A%29%28%60%7B3%2C%7D%7C~%7B3%2C%7D%29%28.%2A%29%24&testString=%20%20%60%60%60js
const FENCE_LIKE = /^([ \t]*)(`{3,}|~{3,})(.*)$/;
// One quote or callout marker with up to three spaces before it and an optional space after: matches "> " and "   >", rejects "    >".
// https://regex101.com/?regex=%5E%20%7B0%2C3%7D%3E%5B%20%5Ct%5D%3F&testString=%20%3E%20text
const MARKER = /^ {0,3}>[ \t]?/;
// Properties at the very top of a note: matches "---".
// https://regex101.com/?regex=%5E---%5B%20%5Ct%5D%2A%24&testString=---
const FRONTMATTER_EDGE = /^---[ \t]*$/;
// The end of a property block: matches "---" and "...".
// https://regex101.com/?regex=%5E%28%3F%3A---%7C%5C.%5C.%5C.%29%5B%20%5Ct%5D%2A%24&testString=...
const FRONTMATTER_END = /^(?:---|\.\.\.)[ \t]*$/;
// An Obsidian comment marker: matches each "%%" in "a %%b%% c".
// https://regex101.com/?regex=%25%25&flags=g&testString=a%20%25%25b%25%25%20c
const COMMENT_MARK = /%%/g;
// A math block marker: matches each "$$" in "$$x$$".
// https://regex101.com/?regex=%5C%24%5C%24&flags=g&testString=%24%24x%24%24
const MATH_MARK = /\$\$/g;
// The last HTML comment opener or closer on a line: matches "-->" in "<!-- a --> b", and "<!--" in "a --> <!-- b".
// https://regex101.com/?regex=%3C!--%28%3F!.%2A%28%3F%3A%3C!--%7C--%3E%29%29%7C--%3E%28%3F!.%2A%28%3F%3A%3C!--%7C--%3E%29%29&testString=a%20--%3E%20%3C!--%20b
const LAST_HTML_COMMENT_MARK = /<!--(?!.*(?:<!--|-->))|-->(?!.*(?:<!--|-->))/;
// Blank or only whitespace: matches "" and "  \t".
// https://regex101.com/?regex=%5E%5Cs%2A%24&testString=%20%20
export const BLANK = /^\s*$/;
// The indent at the start of a line: matches "  \t" in "  \tx", and "" in "x".
// https://regex101.com/?regex=%5E%5B%20%5Ct%5D%2A&testString=%20%20x
export const INDENT = /^[ \t]*/;

/** How many columns wide an indent is, with tabs. */
export const columnsOf = (indent: string) => Array.from(indent).reduce((columns, char) => (char === '\t' ? columns + TAB_WIDTH - (columns % TAB_WIDTH) : columns + 1), 0);

/** Split off the quote and callout markers at the start of a line. */
export function splitMarkers(text: string): { prefix: string; depth: number; content: string } {
	const step = (prefix: string, depth: number): { prefix: string; depth: number } => {
		const marker = MARKER.exec(text.slice(prefix.length))?.[0];
		return marker === undefined ? { prefix, depth } : step(prefix + marker, depth + 1);
	};
	const { prefix, depth } = step('', 0);
	return { prefix, depth, content: text.slice(prefix.length) };
}

const withoutCarriageReturn = (line: string) => (line.endsWith('\r') ? line.slice(0, -1) : line);

/** Every line of the note. */
export const readLines = (text: string): NoteLine[] => text.split('\n').map((raw, index) => ({ index, text: withoutCarriageReturn(raw) }));

/** How many lines at the top of the note are properties. */
function frontmatterLength(lines: readonly NoteLine[]): number {
	if (!FRONTMATTER_EDGE.test(lines[0]?.text ?? '')) return 0;
	const end = lines.findIndex((line, index) => index > 0 && FRONTMATTER_END.test(line.text));
	return end === -1 ? 0 : end + 1;
}

interface Fence {
	char: string;
	length: number;
	columns: number;
	depth: number;
}

/** Where the reading is, between lines. */
interface ReadState {
	fence: Fence | null;
	inComment: boolean;
	inHtmlComment: boolean;
	inMath: boolean;
	inIndentedCode: boolean;
	previousBlank: boolean;
	/** Whether the last line with text belongs to a list, so an indented line under it is part of the list, not code. */
	inList: boolean;
	/** Lines that are ordinary text, where a list item can be. */
	text: NoteLine[];
}

const countOf = (pattern: RegExp, text: string) => (text.match(pattern) ?? []).length;
const toggles = (pattern: RegExp, text: string) => countOf(pattern, text) % TOGGLE_PARITY === 1;

function readFence(content: string): (Omit<Fence, 'depth'> & { info: string }) | null {
	const match = FENCE_LIKE.exec(content);
	if (match === null) return null;
	const [, indent = '', run = '', info = ''] = match;
	if (run.length < MIN_FENCE) return null;
	return { char: run.charAt(0), length: run.length, columns: columnsOf(indent), info };
}

/** The state after a line inside a fenced code block: still inside, or out again once a fence closes it. */
function insideFence(state: ReadState, fence: Fence, content: string): ReadState {
	const line = readFence(content);
	const closes = line !== null && line.char === fence.char && line.length >= fence.length && line.columns <= fence.columns + CLOSER_SLACK && line.info.trim() === '';
	return { ...state, fence: closes ? null : fence, previousBlank: false };
}

/** Whether an HTML comment is still open after this line. */
function htmlCommentAfter(open: boolean, text: string): boolean {
	const last = LAST_HTML_COMMENT_MARK.exec(text)?.[0];
	return last === undefined ? open : last === '<!--';
}

/** Read one line, keeping track of code blocks, comments and math, where a list-like line is not a list item. */
function readLine(state: ReadState, line: NoteLine): ReadState {
	const { depth, content } = splitMarkers(line.text);
	const fence = state.fence !== null && depth < state.fence.depth ? null : state.fence;
	if (fence !== null) return insideFence(state, fence, content);
	if (state.inComment) return { ...state, inComment: !toggles(COMMENT_MARK, line.text) };
	if (state.inHtmlComment) return { ...state, inHtmlComment: htmlCommentAfter(true, line.text) };
	if (state.inMath) return { ...state, inMath: !toggles(MATH_MARK, line.text) };

	const blank = BLANK.test(content);
	const indent = columnsOf(INDENT.exec(content)?.[0] ?? '');
	const indentedCode = !blank && indent >= CODE_INDENT && !state.inList && (state.previousBlank || state.inIndentedCode);
	if (indentedCode) return { ...state, inIndentedCode: true, previousBlank: false };

	const opener = readFence(content);
	if (opener !== null && (opener.char === '~' || !opener.info.includes('`'))) {
		return { ...state, fence: { char: opener.char, length: opener.length, columns: opener.columns, depth }, inIndentedCode: false, previousBlank: false };
	}

	const inList = blank ? state.inList : LIST_ITEM.test(content) || (state.inList && indent > 0);
	return {
		...state,
		inComment: toggles(COMMENT_MARK, line.text),
		inHtmlComment: htmlCommentAfter(false, line.text),
		inMath: toggles(MATH_MARK, line.text),
		inIndentedCode: blank && state.inIndentedCode,
		previousBlank: blank,
		inList,
		text: [...state.text, line],
	};
}

/** The lines of a note that are ordinary text: not properties, code, comments or math. */
export function textLines(text: string): NoteLine[] {
	const lines = readLines(text);
	const start: ReadState = { fence: null, inComment: false, inHtmlComment: false, inMath: false, inIndentedCode: false, previousBlank: true, inList: false, text: [] };
	return lines.slice(frontmatterLength(lines)).reduce(readLine, start).text;
}
