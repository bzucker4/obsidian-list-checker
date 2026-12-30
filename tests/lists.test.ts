import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyProblem, AuditOptions, auditLists, judgeLine } from '../src/lists';

const options: AuditOptions = { flagNumbering: true, flagMixedBullets: true };
const summary = (text: string, opts: AuditOptions = options) => auditLists(text, opts).map((problem) => [problem.kind, problem.line.index, problem.repaired]);
const fixFirst = (text: string) => {
	const [problem] = auditLists(text, options);
	assert.ok(problem);
	return applyProblem(text, problem);
};

test('finds lines that look like list items but are not, and says why', () => {
	const cases: [string, string, string][] = [
		['• Milk', 'odd-bullet', '- Milk'],
		['  ◦Milk', 'odd-bullet', '  - Milk'],
		['•\u00a0\u00a0Milk', 'odd-bullet', '- Milk'],
		['-\u00a0Milk', 'odd-space', '- Milk'],
		['2.\u3000Milk', 'odd-space', '2. Milk'],
		['-Milk', 'no-space', '- Milk'],
		['\t+eggs', 'no-space', '\t+ eggs'],
		['1)Milk', 'no-space', '1) Milk'],
		['-[[Note]]', 'no-space', '- [[Note]]'],
	];
	cases.forEach(([line, reason, repaired]) => assert.deepEqual(judgeLine(line, ['- a']), { reasons: [reason], repaired }, line));
});

test('leaves real items and other lines alone', () => {
	['- a', '-', '1. a', '---', '* * *', '*emphasis* here', '**bold**', '-5 degrees', '--flag', '-v verbose', '-rf', '1.5 kg', '1.a. Setup', '2024.', 'a • b', '•', 'Text', ''].forEach((line) =>
		assert.equal(judgeLine(line, ['- a']), null, JSON.stringify(line)),
	);
});

test('only counts a missing space next to another item', () => {
	assert.deepEqual(summary('Thanks,\n-Anna'), []);
	assert.deepEqual(summary('-Milk\n-Eggs').length, 2);
	assert.deepEqual(summary('- Milk\n\n-Eggs'), []);
});

test('leaves out quotes, code blocks, properties, comments and math', () => {
	assert.deepEqual(summary(['---', 'a: 1', '---', '```', '• a', '```', '> • b', '%%', '• c', '%%', '$$', '• d', '$$', '', '    • e'].join('\n')), []);
});

test('finds numbers out of order and fixes the whole list', () => {
	const [problem] = auditLists('1. a\n2. b\n2. c\n5. d', options);
	assert.deepEqual([problem?.kind, problem?.line.index, problem?.number, problem?.expected, problem?.alsoChanged.size], ['numbering', 2, 2, 3, 1]);
	assert.equal(fixFirst('1. a\n2. b\n2. c\n5. d'), '1. a\n2. b\n3. c\n4. d');
	assert.equal(fixFirst('1. a\n\n3. b'), '1. a\n\n2. b');
	assert.deepEqual(summary('1. a\n3. b', { ...options, flagNumbering: false }), []);
});

test('leaves numbering people use on purpose alone', () => {
	['5. a\n6. b', '0. a\n1. b', '1. a\n1. b\n1. c', '3. a\n2. b\n1. c', '1. a\n2. b\n1. c\n2. d', '1. a\n\nText\n\n4. b', '1. a\n2) b', '1. a\n\n## Next\n3. b', '1. a\n2. b\n---\n4. c'].forEach((text) =>
		assert.deepEqual(summary(text), [], JSON.stringify(text)),
	);
});

test('numbers nested lists on their own and carries on after nested items, text and code', () => {
	assert.deepEqual(summary('1. a\n\t1. x\n\t2. y\n2. b\n\t- z\n3. c'), []);
	assert.deepEqual(summary('1. a\n   ```\n   code\n   ```\n2. b\n\n   more\n\n3. c'), []);
	assert.deepEqual(summary('1. a\n\t1. x\n\t3. y\n2. b'), [['numbering', 2, '\t2. y']]);
});

test('keeps lines under an item when its number gets longer', () => {
	const nine = Array.from({ length: 9 }, (_, index) => `${index + 1}. a`).join('\n');
	assert.equal(fixFirst(`${nine}\n9. b\n   - c\n\n   text\n\t- d`), `${nine}\n10. b\n    - c\n\n    text\n\t- d`);
});

test('counts a line that is not read as an item yet, so the numbers after it are right', () => {
	assert.deepEqual(summary('1. a\n2.b\n3. c'), [['not-an-item', 1, '2. b']]);
});

test('finds lists split by mixed bullet signs', () => {
	assert.equal(fixFirst('- a\n* b\n\t+ x\n+ c\n- d'), '- a\n- b\n\t+ x\n- c\n- d');
	assert.deepEqual(summary('- a\n\t* b\n- c'), []);
	assert.deepEqual(summary('- a\n\n* b'), []);
	assert.deepEqual(summary('- a\n* - -'), []);
	assert.deepEqual(summary('- a\n* b', { ...options, flagMixedBullets: false }), []);
});

test('keeps Windows line breaks when fixing', () => {
	assert.equal(fixFirst('1. a\r\n3. b\r\n4. c\r\n'), '1. a\r\n2. b\r\n3. c\r\n');
});
