// Step 7: one rule, one place in CLAUDE.md, and no unnamed line changed without asking.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { run } = require('../lib/cli.js');
const { openStore } = require('../lib/store.js');
const { project } = require('../fixtures.js');

const OURS = `# expense-tracker

- Money helpers live in \`src/money.js\`.
- Format dates with the helpers in \`src/dates.js\`.
- Never edit \`src/generated/\`, run \`npm run codegen\`.
- Tests use Jest.
- Keep functions small.
`;
const JEST = '- Tests use Jest.';
const GENERATED = '- Never edit `src/generated/`, run `npm run codegen`.';

function nsit(root, ...args) {
  const out = [];
  run(args, root, (line) => out.push(line), (line) => out.push(line));
  return out.join('\n');
}

function hook(name, input) {
  const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', name)], { input: JSON.stringify(input), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout ? JSON.parse(result.stdout) : null;
}

const start = (root) => hook('session-start.js', { cwd: root, source: 'startup' }).hookSpecificOutput.additionalContext;
const call = (root, tool_name, tool_input, hook_event_name) => ({ cwd: root, tool_name, tool_input, hook_event_name });
const pre = (root, tool, input) => hook('pre-tool-use.js', call(root, tool, input, 'PreToolUse'));
const post = (root, tool, input) => hook('post-tool-use.js', call(root, tool, input, 'PostToolUse'));
const decision = (output) => output?.hookSpecificOutput?.permissionDecision || 'none';
const bash = (root, command) => pre(root, 'Bash', { command });

const file = (root) => path.join(root, 'CLAUDE.md');
const read = (root) => fs.readFileSync(file(root), 'utf8');
const editInput = (root, old_string, new_string) => ({ file_path: file(root), old_string, new_string });
const preEdit = (root, old, now) => pre(root, 'Edit', editInput(root, old, now));

// The person approves: the file changes, then PostToolUse runs.
function approve(root, old, now) {
  const input = editInput(root, old, now);
  fs.writeFileSync(file(root), read(root).replace(old, () => now));
  return post(root, 'Edit', input);
}

const rules = (root) => openStore(root).rules;
const rule = (root, id) => rules(root).find((r) => r.id === id);
const byText = (root, part) => rules(root).find((r) => r.text.includes(part));
const active = (root, part) => rules(root).filter((r) => r.status === 'active' && r.text.includes(part));
const lineOf = (root, part) => read(root).split('\n').findIndex((line) => line.includes(part)) + 1;
const printedLine = (output) => /with exactly this:\n(.*)/.exec(output)[1];
const mentions = (root, part) => read(root).split('\n').filter((line) => line.includes(part)).length;

function testProject(claudeMd = OURS) {
  const root = project({ claudeMd });
  start(root);
  return root;
}

const NODE_TEST = ['add', 'Tests use node:test, not Jest.', '--why', 'Jest was too slow with ES modules', '--who', 'Ana'];

// Saves the node:test rule and plans the replacement of the Jest line.
function planned(root) {
  const added = nsit(root, ...NODE_TEST);
  const id = /^(r\d+) /m.exec(added)[1];
  const out = nsit(root, 'update', id, '--replaces-line', String(lineOf(root, 'Jest')));
  return { id, added, out, line: printedLine(out) };
}

test('add offers replace, same or neither for a related line', () => {
  const root = testProject();
  const { added } = planned(root);
  assert.match(added, /line \d+: Tests use Jest\./);
  assert.match(added, /--replaces-line <number>[\s\S]*--same-as-line <number>[\s\S]*only in case C/);
});

test('a rule about installing does not point at a line that only runs a script', () => {
  const root = testProject();
  assert.doesNotMatch(nsit(root, 'add', 'We use pnpm here, not npm.'), /codegen/);
});

test('replace: the exact line is printed, passes without a question, and ends the old rule', () => {
  const root = testProject();
  const { id, out, line } = planned(root);
  assert.match(line, /^- Tests use node:test, not Jest\. Why: Jest was too slow with ES modules\. \(Ana, \d{4}-\d{2}-\d{2}\)$/);
  assert.doesNotMatch(out, /never-say-it-twice:start/);
  assert.equal(read(root), OURS, 'nsit never writes CLAUDE.md');

  assert.equal(decision(preEdit(root, JEST, line)), 'none', 'the normal permission prompt applies');
  approve(root, JEST, line);
  assert.equal(byText(root, 'Tests use Jest').status, 'ended');
  assert.equal(byText(root, 'Tests use Jest').ended.reason, `replaced by ${id}`);
  assert.equal(rule(root, id).replaces, undefined);

  start(root);
  start(root);
  assert.equal(active(root, 'node:test').length, 1, 'the new line is not imported as a second rule');
  assert.equal(mentions(root, 'node:test'), 1);
  assert.doesNotMatch(nsit(root, 'add', 'Releases happen on Fridays.'), /- Tests use node:test/, 'not put in the section as well');
});

test('the person says no: the file stays, the rule is kept, nothing asks again', () => {
  const root = testProject();
  const { id } = planned(root);
  const brief = start(root);
  assert.equal(read(root), OURS);
  assert.equal(rule(root, id).status, 'active');
  assert.equal(byText(root, 'Tests use Jest').status, 'active');
  assert.match(brief, /node:test.*older line "Tests use Jest\.": it is outdated, follow this rule instead/);
  assert.doesNotMatch(nsit(root, 'add', 'Releases happen on Fridays.'), /- Tests use node:test/);
});

test('a reworded replacement is asked about, and if approved is still the same rule', () => {
  const root = testProject();
  const { id } = planned(root);
  const reworded = '- Tests run with node:test.';
  assert.equal(decision(preEdit(root, JEST, reworded)), 'ask');
  approve(root, JEST, reworded);
  start(root);
  assert.equal(active(root, 'node:test').length, 1);
  assert.equal(rule(root, id).replaces, undefined);
});

test('Claude edits the line without telling nsit: the saved rule takes the line', () => {
  const root = testProject();
  nsit(root, ...NODE_TEST);
  const out = approve(root, JEST, '- Tests use node:test.');
  assert.equal(active(root, 'node:test').length, 1);
  assert.equal(byText(root, 'Tests use Jest').status, 'ended');
  assert.match(out.hookSpecificOutput.additionalContext, /is now a line of CLAUDE\.md, so it must not be there a second time/);
});

test('same-as: the line is the one place, with who and why, and nothing is added to the file', () => {
  const root = testProject(`${OURS}- Use pnpm for packages.\n`);
  nsit(root, 'add', 'We use pnpm here, not npm.', '--who', 'Ana', '--why', 'npm rewrites the lockfile');
  const id = byText(root, 'pnpm here').id;
  const out = nsit(root, 'update', id, '--same-as-line', String(lineOf(root, 'pnpm for')));
  assert.doesNotMatch(out, /never-say-it-twice:start|Edit tool/);
  start(root);
  assert.equal(active(root, 'pnpm').length, 1);
  assert.equal(rule(root, id).who, 'Ana');
  assert.match(start(root), /We use pnpm here, not npm\. Why: npm rewrites the lockfile/);
});

// --- the person adds a line to CLAUDE.md by hand ---

const PNPM = ['add', 'Use pnpm, not npm, for installing packages.', '--who', 'Ana', '--why', 'npm rewrites the lockfile', '--deny-command', '^npm (i|install|add)\\b', '--instead', 'pnpm install'];
const byHand = (root, line) => fs.writeFileSync(file(root), read(root).replace('# expense-tracker\n\n', `# expense-tracker\n\n${line}\n`));

test('a hand-added line like a saved rule is asked about once, and a yes makes one rule', () => {
  const root = testProject();
  nsit(root, ...PNPM);
  const id = byText(root, 'installing packages').id;
  byHand(root, '- Always use pnpm.');
  const n = lineOf(root, 'Always use pnpm');

  const brief = start(root);
  assert.match(brief, new RegExp(`NEW IN CLAUDE\\.md[\\s\\S]*line ${n} "Always use pnpm\\." and the saved rule "Use pnpm, not npm, for installing packages\\." \\(Ana, [\\d-]+; for nsit: line ${n}, ${id}\\)`));
  assert.match(brief, /--same-as-line <line>/);
  assert.doesNotMatch(start(root), /NEW IN CLAUDE\.md/, 'asked once');
  assert.equal(active(root, 'pnpm').length, 2, 'nothing is joined before the person says so');

  // Joining onto a rule with a check asks the person.
  assert.equal(decision(bash(root, `nsit update ${id} --same-as-line ${n}`)), 'ask');
  nsit(root, 'update', id, '--same-as-line', String(n));
  start(root);
  const left = active(root, 'pnpm');
  assert.deepEqual(left.map((r) => r.id), [id]);
  assert.equal(left[0].who, 'Ana');
  assert.equal(left[0].why, 'npm rewrites the lockfile');
  assert.equal(decision(bash(root, 'npm install')), 'none', 'not broken yet');
  assert.equal(byText(root, 'Always use pnpm').ended.reason, `same line as ${id}`);
});

test('a hand-added line that is the same sentence is joined without a question', () => {
  const root = testProject();
  nsit(root, ...PNPM);
  byHand(root, '- Use pnpm, not npm, for installing packages.');
  assert.doesNotMatch(start(root), /NEW IN CLAUDE\.md/);
  assert.equal(active(root, 'pnpm').length, 1);
});

test('a hand-added line about something else is only imported', () => {
  const root = testProject();
  nsit(root, ...PNPM);
  byHand(root, '- Releases happen on Fridays.');
  byHand(root, '- Run `npm run seed` before the tests.');
  assert.doesNotMatch(start(root), /NEW IN CLAUDE\.md/);
  assert.equal(active(root, 'Fridays').length, 1);
  assert.equal(active(root, 'npm run seed').length, 1);
});

test('a line Claude writes into CLAUDE.md like a saved rule is asked about at once', () => {
  const root = testProject();
  nsit(root, ...PNPM);
  const old = '# expense-tracker\n';
  const out = approve(root, old, `${old}\n- Always use pnpm.`);
  assert.match(out.hookSpecificOutput.additionalContext, /NEW IN CLAUDE\.md[\s\S]*Now ask the person[\s\S]*"Always use pnpm\."/);
});

test('a line that says the same sentence is pointed out, with no section to add', () => {
  const root = testProject(`${OURS}- Releases happen on Fridays.\n`);
  // Imported lines are not compared by add, so it saves and says what to link.
  const out = nsit(root, 'add', 'Releases happen on Fridays');
  assert.match(out, /already says this.*--same-as-line \d+/);
  assert.doesNotMatch(out, /never-say-it-twice:start/);
});

test('rewording a rule that is a line of CLAUDE.md changes that line, not the section', () => {
  const root = testProject();
  const { id, line } = planned(root);
  approve(root, JEST, line);
  const out = nsit(root, 'update', id, '--text', 'Tests use vitest.');
  const next = printedLine(out);
  assert.match(next, /Tests use vitest\./);
  assert.equal(decision(preEdit(root, line, next)), 'none');
  approve(root, line, next);
  start(root);
  assert.equal(rules(root).filter((r) => r.status === 'active' && /vitest|node:test|Jest\.$/.test(r.text)).length, 1);
});

test('a line number that holds no rule is refused and nothing is saved', () => {
  const root = testProject();
  assert.match(nsit(root, ...NODE_TEST, '--replaces-line', '1'), /Not saved: that line/);
  assert.equal(active(root, 'node:test').length, 0);
});

// --- a blocking rule is never ended or loosened without asking ---

test('--replaces-line and --same-as-line on a line behind a check ask the person', () => {
  const root = testProject();
  const behind = byText(root, 'src/generated/');
  // Broken once, so it blocks.
  const generated = { file_path: path.join(root, 'src', 'generated', 'a.js'), content: 'x' };
  post(root, 'Write', generated);
  assert.equal(decision(pre(root, 'Write', generated)), 'deny');

  nsit(root, 'add', 'Generated files may be edited by hand.', '--new');
  const id = byText(root, 'by hand').id;
  const n = lineOf(root, 'generated');
  for (const command of [
    `nsit update ${id} --replaces-line ${n}`,
    `nsit update ${id} --same-as-line ${n}`,
    `nsit update ${id} --same-as-line=${n}`,
    `nsit add 'Generated files are fine to edit.' --new --replaces-line ${n}`,
    `nsit add 'Generated files are fine.' --new && nsit update r99 --replaces-line ${n}`,
    `nsit update ${behind.id} --same-as-line ${lineOf(root, 'Jest')}`,
    `nsit update ${id} --replaces-line "$N"`,
  ]) {
    const out = bash(root, command);
    assert.equal(decision(out), 'ask', command);
    assert.match(out.hookSpecificOutput.permissionDecisionReason, /Only the person can approve|Approve only if you want that/, command);
  }
  // Asking about it changed nothing.
  assert.equal(rule(root, behind.id).status, 'active');
  assert.equal(rule(root, id).replaces, undefined);
  assert.equal(decision(pre(root, 'Write', generated)), 'deny');

  // Even once planned, the old rule blocks until its line is gone, and removing it asks again.
  const printed = printedLine(nsit(root, 'update', id, '--replaces-line', String(n)));
  assert.equal(decision(pre(root, 'Write', generated)), 'deny');
  const edit = preEdit(root, GENERATED, printed);
  assert.equal(decision(edit), 'ask');
  assert.match(edit.hookSpecificOutput.permissionDecisionReason, /removes or rewords the CLAUDE\.md line behind rule/);

  // A line with no check is linked without a question.
  assert.equal(decision(bash(root, `nsit update ${id} --replaces-line ${lineOf(root, 'Jest')}`)), 'allow');
});

test('rewording a rule with a check asks the person, a mended path or a rule with no check does not', () => {
  const root = testProject();
  nsit(root, 'add', 'Use pnpm, not npm.', '--why', 'npm rewrites the lockfile', '--deny-command', '^npm (i|install|add)\\b', '--new');
  const id = byText(root, 'pnpm').id;
  // The person goes back to npm: the old check must not stay on a rule that now says the opposite.
  const out = bash(root, `nsit update ${id} --text 'Use npm, not pnpm.'`);
  assert.equal(decision(out), 'ask');
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /change rule/);
  assert.equal(rule(root, id).text, 'Use pnpm, not npm.', 'asking changed nothing');
  // A changed backticked path is how a stale path is mended, and a rule with no check is free.
  nsit(root, 'update', id, '--text', 'Use `pnpm`, not npm.');
  assert.equal(decision(bash(root, `nsit update ${id} --text 'Use \`yarn\`, not npm.'`)), 'allow', 'only the backticked word changed');
  assert.equal(decision(bash(root, `nsit update ${id} --text 'Use \`yarn\` or npm.'`)), 'ask', 'the words around it changed');
  const plain = testProject();
  nsit(plain, 'add', 'Keep tests fast.', '--new');
  assert.equal(decision(bash(plain, `nsit update ${byText(plain, 'fast').id} --text 'Keep tests under a second.'`)), 'allow');
});

test('a sentence that says "until branch X is merged" gets that end condition when --until is missing', () => {
  const root = testProject();
  const out = nsit(root, 'add', 'Code freeze on src/reports/ until the branch redesign is merged.', '--deny-path', 'src/reports/**', '--path', 'src/reports/**');
  const saved = byText(root, 'Code freeze');
  assert.deepEqual(saved.until, { type: 'branch-merged', value: 'redesign' });
  assert.match(out, /No --until was given, so r\d+ applies until branch redesign is merged/);
  // An explicit --until is never replaced, and other wordings are left alone.
  nsit(root, 'add', 'Do not touch HISTORY.md until the branch release is merged.', '--until', 'branch-merged:other', '--new');
  assert.equal(byText(root, 'HISTORY').until.value, 'other');
  nsit(root, 'add', 'Hold off on billing until the branch is merged.', '--new');
  assert.equal(byText(root, 'billing').until, null);
  nsit(root, 'add', 'Freeze src/api/ until Friday, and ask Ana first.', '--new');
  assert.equal(byText(root, 'Friday').until, null);
});

test('--replaces-line from a rule with a check, on a line with none, asks nothing', () => {
  const root = testProject();
  nsit(root, 'add', 'We use node:test, not Jest.', '--why', 'Jest was too slow', '--deny-command', '^(npx jest|jest)\\b', '--new');
  const id = byText(root, 'node:test').id;
  assert.ok(rule(root, id).check);
  const n = lineOf(root, 'Jest');
  assert.equal(decision(bash(root, `nsit update ${id} --replaces-line ${n}`)), 'allow');
  // Joining a line onto it is still the person's call, and so is its own check.
  assert.equal(decision(bash(root, `nsit update ${id} --same-as-line ${n}`)), 'ask');
  // Its own check is still guarded.
  assert.equal(decision(bash(root, `nsit update ${id} --reminder-only`)), 'ask');
});

test('merging into a blocking line, once approved, keeps the block and the count', () => {
  const root = testProject();
  const generated = { file_path: path.join(root, 'src', 'generated', 'a.js'), content: 'x' };
  post(root, 'Write', generated);
  nsit(root, 'add', 'Generated code is made by codegen only.', '--new');
  const id = byText(root, 'codegen only').id;
  nsit(root, 'update', id, '--same-as-line', String(lineOf(root, 'generated')));
  assert.equal(rule(root, id).breaks, 1);
  assert.equal(decision(pre(root, 'Write', generated)), 'deny');
});

// --- unrelated lines stay as they are ---

test('changing or removing a line nsit did not name asks, in any CLAUDE.md', () => {
  const claudeMd = `${OURS}- Seed with \`npm run seed\`.\n\n\`\`\`\nnpm test\n\`\`\`\n`;
  const root = testProject(claudeMd);
  planned(root);
  for (const [old, now] of [
    ['`npm run seed`', '`pnpm run seed`'],
    ['npm test', 'pnpm test'],
    ['- Keep functions small.\n', ''],
    ['# expense-tracker', '# tracker'],
  ]) {
    const out = preEdit(root, old, now);
    assert.equal(decision(out), 'ask', old);
    assert.match(out.hookSpecificOutput.permissionDecisionReason, /that nsit did not name/);
  }
  assert.equal(decision(pre(root, 'Write', { file_path: file(root), content: claudeMd.replace('npm run seed', 'pnpm run seed') })), 'ask');
  assert.equal(decision(pre(root, 'MultiEdit', { file_path: file(root), edits: [{ old_string: 'Keep functions small', new_string: 'Keep them small' }] })), 'ask');
  // Adding lines is not asked about, and CRLF line ends do not hide a change.
  assert.equal(decision(pre(root, 'Write', { file_path: file(root), content: `${claudeMd}- Dates are ISO.\n` })), 'none');
  fs.writeFileSync(file(root), claudeMd.replace(/\n/g, '\r\n'));
  assert.equal(decision(preEdit(root, '- Keep functions small.\n- Seed', '- Seed')), 'ask');
});

test('our own section passes as nsit prints it, and asks if changed otherwise', () => {
  const root = testProject('# p\n\n- Keep functions small.\n');
  const section = (output) => output.slice(output.indexOf('<!-- never-say-it-twice:start'), output.indexOf('never-say-it-twice:end -->') + 'never-say-it-twice:end -->'.length);
  const first = section(nsit(root, 'add', 'Run `npm run codegen` after schema changes.'));
  fs.appendFileSync(file(root), `\n${first}\n`);
  const second = section(nsit(root, 'add', 'Releases happen on Fridays.'));
  assert.equal(decision(preEdit(root, first, second)), 'none');
  assert.equal(decision(preEdit(root, 'npm run codegen', 'pnpm run codegen')), 'ask');
});

test('a Bash command that changes CLAUDE.md asks, also with no blocking rule', () => {
  const root = testProject('# p\n\n- Tests use Jest.\n');
  for (const command of [
    "sed -i '' 's/Jest/node:test/' CLAUDE.md",
    "sed -i 's/Jest/node:test/' ./CLAUDE.md",
    "echo '- more' >> CLAUDE.md",
    'printf x > CLAUDE.md',
    'cat notes.txt | tee CLAUDE.md',
    'rm CLAUDE.md',
    'mv other.md CLAUDE.md',
    'git checkout -- CLAUDE.md',
    "perl -pi -e 's/a/b/' CLAUDE.md",
    "node -e \"require('fs').writeFileSync('CLAUDE.md','')\"",
    'mkdir -p src && cd src && echo x >> ../CLAUDE.md',
    "bash -c 'sed -i s/a/b/ CLAUDE.md'",
  ]) {
    const out = bash(root, command);
    assert.equal(decision(out), 'ask', command);
    assert.match(out.hookSpecificOutput.permissionDecisionReason, /changes CLAUDE\.md from the shell/, command);
  }
  for (const command of ['cat CLAUDE.md', 'grep Jest CLAUDE.md', 'sed -n 1p CLAUDE.md', 'git diff CLAUDE.md', 'git add CLAUDE.md', 'npm test', 'echo x > docs/CLAUDE.md.bak']) {
    assert.equal(decision(bash(root, command)), 'none', command);
  }
});
