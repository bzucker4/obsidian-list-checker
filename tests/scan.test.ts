import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyFixes, collectFindings, findingId, fixedText, problemsIn, ScanOptions } from '../src/scan';
import { fakeVault } from './setup/fake-vault';

const options: ScanOptions = { flagNumbering: true, flagMixedBullets: true, ignored: new Set() };

test('lists findings note by note with line numbers and the fixed line', async () => {
	const { app, notes } = fakeVault({ 'b.md': 'Intro\n• Milk', 'a.md': '1. A\n3. B', 'c.txt': '• not a note' });
	const findings = await collectFindings(app, notes, options);
	assert.deepEqual(
		findings.map((finding) => [finding.path, finding.line, finding.text, finding.repaired]),
		[
			['a.md', 2, '3. B', '2. B'],
			['b.md', 2, '• Milk', '- Milk'],
		],
	);
});

test("follows Obsidian's own index of list items when it has one", async () => {
	const { app, notes } = fakeVault({ 'a.md': '• a\n• b', 'b.md': '1. a\n3. b' }, { 'a.md': { listItems: [0] }, 'b.md': {} });
	assert.deepEqual(
		(await collectFindings(app, notes, options)).map((finding) => finding.text),
		['• b'],
	);
});

test('leaves out findings marked as fine', () => {
	const [first] = problemsIn('• a\n• b', 'n.md', options);
	assert.ok(first);
	assert.deepEqual(
		problemsIn('• a\n• b', 'n.md', { ...options, ignored: new Set([findingId('n.md', first.key)]) }).map((finding) => finding.text),
		['• b'],
	);
});

test('fixes several kinds of problem in one pass', () => {
	const text = '1. a\n3. b\n\t- x\n\t* y\n4. c\n\n-Milk\n-Eggs';
	const result = fixedText(text, problemsIn(text, 'n.md', options));
	assert.equal(result.text, '1. a\n2. b\n\t- x\n\t- y\n3. c\n\n- Milk\n- Eggs');
	assert.equal(problemsIn(result.text, 'n.md', options).length, 0);
});

test('fixes copies of the same line one after another', () => {
	const text = '• a\n• a\n• a';
	const findings = problemsIn(text, 'n.md', options);
	const result = findings.reduce((now, finding) => fixedText(now, [finding]).text, text);
	assert.equal(result, '- a\n- a\n- a');
});

test('skips a line that changed since the check, and fixes a line that only moved', () => {
	const [finding] = problemsIn('• a', 'n.md', options);
	assert.ok(finding);
	assert.equal(fixedText('New\n• a', [finding]).text, 'New\n- a');
	const changed = fixedText('• a b', [finding]);
	assert.deepEqual([changed.text, changed.fixed.size], ['• a b', 0]);
});

test('saves fixes through the vault and reports each outcome', async () => {
	const { app, contents } = fakeVault({ 'a.md': '• a\nText' });
	const findings = problemsIn(contents['a.md'] ?? '', 'a.md', options);
	const outcomes = await applyFixes(app, 'a.md', [...findings, { kind: 'not-an-item', key: 'none', text: '• gone' }]);
	assert.equal(contents['a.md'], '- a\nText');
	assert.deepEqual([...outcomes.values()], ['fixed', 'changed']);
	assert.deepEqual([...new Set((await applyFixes(app, 'missing.md', findings)).values())], ['gone']);
});
