// Step 9: rules end when their condition is met, never on a guess, and paths that are gone are
// flagged without anything being changed.
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { run, wouldLoosen } = require('../lib/cli.js');
const { openStore } = require('../lib/store.js');
const { settle, spotUntil } = require('../lib/until.js');
const { staleRefs } = require('../lib/stale.js');
const { project } = require('../fixtures.js');

const git = (root, ...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

function write(root, file, content = `${file}\n`) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), content);
}

function commit(root, file, content) {
  write(root, file, content);
  git(root, 'add', '--', file);
  git(root, 'commit', '-qm', `change ${file}`);
}

function repo(options = {}) {
  const root = project({ envFile: false, ...options });
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  commit(root, 'src/reports/monthly.js');
  return root;
}

// A branch with two commits of its own; main moves on too, so a merge is not a fast-forward.
function withBranch(root, { diverge = true } = {}) {
  git(root, 'switch', '-qc', 'redesign');
  commit(root, 'src/reports/categories.js');
  commit(root, 'src/reports/monthly.js', 'by category\n');
  git(root, 'switch', '-q', 'main');
  if (diverge) commit(root, 'src/other.js');
}

const squash = (root) => {
  git(root, 'merge', '--squash', '-q', 'redesign');
  git(root, 'commit', '-qm', 'Redesign (#4)');
};

function nsit(root, ...args) {
  const out = [];
  run(args, root, (line) => out.push(line), (line) => out.push(line));
  return out.join('\n');
}

const BAN = "Don't touch `src/reports/` until it is done.";
const save = (root, until, extra = ['--deny-path', 'src/reports/']) => nsit(root, 'add', BAN, ...extra, '--until', until);
const rule = (root, id = 'r1') => openStore(root).find(id);
const check = (root) => settle(openStore(root));

function hook(name, input) {
  const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', name)], { input: JSON.stringify(input), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout ? JSON.parse(result.stdout) : null;
}
const startAll = (root) => hook('session-start.js', { cwd: root, source: 'startup' });
const start = (root) => startAll(root).hookSpecificOutput.additionalContext;
const preEdit = (root, file) => hook('pre-tool-use.js', { cwd: root, hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(root, file), old_string: 'a', new_string: 'b' } });
const decision = (output) => output?.hookSpecificOutput?.permissionDecision || 'none';

const breakIt = (root) => {
  const store = openStore(root);
  store.find('r1').breaks = 1;
  store.save();
};

// --- branch merged ---

test('a merge commit ends the rule, with the reason, and it blocks no more', () => {
  const root = repo();
  withBranch(root);
  save(root, 'branch-merged:redesign');
  breakIt(root);
  assert.equal(check(root).ended.length, 0, 'not merged yet');
  assert.equal(decision(preEdit(root, 'src/reports/monthly.js')), 'deny');
  git(root, 'merge', '--no-edit', '-q', 'redesign');
  const out = startAll(root);
  assert.equal(rule(root).status, 'ended');
  assert.match(rule(root).ended.reason, /merge commit brought it into main/);
  assert.match(out.hookSpecificOutput.additionalContext, /ENDED just now[\s\S]*r1[\s\S]*--reopen/);
  assert.match(out.systemMessage, /r1 has ended/);
  assert.equal(decision(preEdit(root, 'src/reports/monthly.js')), 'none');
  assert.doesNotMatch(start(root), /ENDED just now/, 'announced once');
});

test('the on-screen line says which rule ended, in its own words, kept to one short line', () => {
  const root = repo();
  withBranch(root);
  save(root, 'branch-merged:redesign');
  git(root, 'merge', '--no-edit', '-q', 'redesign');
  const out = startAll(root);
  const text = rule(root).text;
  assert.ok(out.systemMessage.includes(`r1 has ended: "${text}" (`), out.systemMessage);
  const { personMessage } = require('../lib/notices.js');
  const long = personMessage([{ rule: { id: 'r9', text: 'x'.repeat(300), ended: { reason: 'done' } } }], []);
  assert.match(long, /^never-say-it-twice: r9 has ended: "x{117}\.\.\." \(done\)\./);
});

test('a merge during the session is seen just before the rule would block', () => {
  const root = repo();
  withBranch(root);
  save(root, 'branch-merged:redesign');
  breakIt(root);
  git(root, 'merge', '--no-edit', '-q', 'redesign');
  const out = preEdit(root, 'src/reports/monthly.js');
  assert.equal(decision(out), 'none');
  assert.match(out.hookSpecificOutput.additionalContext, /ENDED just now/);
  assert.match(out.systemMessage, /r1 has ended/);
  assert.equal(rule(root).status, 'ended');
});

test('a merge during the session is seen with the next message, even with no action tried', () => {
  const root = repo();
  withBranch(root);
  save(root, 'branch-merged:redesign');
  startAll(root);
  const prompt = (text) => hook('user-prompt-submit.js', { cwd: root, hook_event_name: 'UserPromptSubmit', prompt: text });
  const before = prompt('hi');
  assert.doesNotMatch(before.hookSpecificOutput.additionalContext, /ENDED/);
  assert.equal(before.systemMessage, undefined);
  git(root, 'merge', '--no-edit', '-q', 'redesign');
  const out = prompt('Add the number of expenses to each month in src/reports/monthly.js.');
  assert.match(out.hookSpecificOutput.additionalContext, /^ENDED just now[\s\S]*r1[\s\S]*--reopen/);
  assert.match(out.hookSpecificOutput.additionalContext, /Saving a rule|nsit/, 'the usual reminder is still there');
  assert.match(out.systemMessage, /r1 has ended/);
  assert.equal(rule(root).status, 'ended');
  assert.equal(prompt('next').systemMessage, undefined, 'announced once');
});

test('a fast-forward counts because the branch was seen ahead', () => {
  const root = repo();
  withBranch(root, { diverge: false });
  save(root, 'branch-merged:redesign');
  git(root, 'merge', '-q', 'redesign');
  assert.equal(check(root).ended.length, 1);
});

test('a squash merge counts, also after the branch is deleted', () => {
  for (const remove of [false, true]) {
    const root = repo();
    withBranch(root);
    save(root, 'branch-merged:redesign');
    squash(root);
    if (remove) git(root, 'branch', '-qD', 'redesign');
    assert.equal(check(root).ended.length, 1, `deleted: ${remove}`);
    assert.match(rule(root).ended.reason, /squash merge/);
  }
});

test('a squash merge whose lines changed again is only "probably": the rule stays and the person is asked', () => {
  const root = repo();
  withBranch(root);
  save(root, 'branch-merged:redesign');
  squash(root);
  commit(root, 'src/reports/monthly.js', 'changed again\n');
  const { ended, open } = check(root);
  assert.equal(ended.length, 0);
  assert.equal(open[0].met, 'probably');
  assert.match(start(root), /probably met[\s\S]*ask the person/);
  assert.equal(rule(root).status, 'active');
});

test('a new branch with no commits is not "merged", and ends only after its work is in main', () => {
  const root = repo();
  git(root, 'branch', 'redesign');
  save(root, 'branch-merged:redesign');
  assert.equal(rule(root).untilSeen.state, 'waiting');
  commit(root, 'src/other.js');
  assert.equal(check(root).ended.length, 0);
  git(root, 'switch', '-q', 'redesign');
  commit(root, 'src/reports/new.js');
  git(root, 'switch', '-q', 'main');
  assert.equal(check(root).ended.length, 0, 'ahead, not merged');
  git(root, 'merge', '--no-edit', '-q', 'redesign');
  assert.equal(check(root).ended.length, 1);
});

test('a branch reset to main, deleted unmerged, unknown, or merged and reverted ends nothing', () => {
  const cases = {
    reset: (root) => git(root, 'branch', '-f', 'redesign', 'main'),
    deleted: (root) => git(root, 'branch', '-qD', 'redesign'),
    reverted: (root) => {
      squash(root);
      git(root, 'revert', '--no-edit', 'HEAD');
    },
    unmerged: () => {},
  };
  for (const [name, act] of Object.entries(cases)) {
    const root = repo();
    withBranch(root);
    save(root, 'branch-merged:redesign');
    act(root);
    const { ended } = check(root);
    // A reverted squash still has its commit in main, so at most it is worth asking about.
    assert.equal(ended.length, 0, name);
    assert.equal(rule(root).status, 'active', name);
  }
  const root = repo();
  const said = save(root, 'branch-merged:redisgn');
  assert.match(said, /can't be told[\s\S]*no branch named redisgn/);
  assert.equal(check(root).ended.length, 0);
});

test('no git, or no main branch: the rule stays', () => {
  const plain = project({ git: false, envFile: false });
  save(plain, 'branch-merged:redesign');
  assert.equal(check(plain).open[0].met, 'unknown');
  const root = repo();
  withBranch(root);
  git(root, 'branch', '-m', 'main', 'trunk');
  save(root, 'branch-merged:redesign');
  git(root, 'merge', '--no-edit', '-q', 'redesign');
  assert.equal(check(root).ended.length, 0);
});

// --- already met when saved ---

test('a branch or date condition already met when saved never ends the rule, and nsit says so', () => {
  const merged = repo();
  withBranch(merged);
  git(merged, 'merge', '--no-edit', '-q', 'redesign');
  const squashed = repo();
  withBranch(squashed);
  squash(squashed);
  for (const [root, until] of [[merged, 'branch-merged:redesign'], [squashed, 'branch-merged:redesign'], [repo(), 'date:2020-01-01']]) {
    assert.match(save(root, until), /ALREADY MET[\s\S]*never ended by itself/, until);
    breakIt(root);
    assert.match(start(root), /already met when the rule was saved/);
    assert.equal(rule(root).status, 'active', until);
    assert.equal(decision(preEdit(root, 'src/reports/monthly.js')), 'deny', until);
  }
});

test('nsit add or update cannot end a blocking rule without the person being asked', () => {
  const root = repo();
  withBranch(root);
  git(root, 'merge', '--no-edit', '-q', 'redesign');
  nsit(root, 'add', BAN, '--deny-path', 'src/reports/');
  breakIt(root);
  const attempts = [
    ['add', BAN, '--until', 'branch-merged:redesign'],
    ['add', BAN, '--until', 'date:2020-01-01'],
    ['add', BAN, '--until', 'date:2099-01-01'],
    ['update', 'r1', '--until', 'branch-merged:redesign'],
    ['update', 'r1', '--until', 'date:2020-01-01'],
    ['update', 'r1', '--until=file-gone:no-such-file'],
  ];
  for (const args of attempts) {
    assert.equal(wouldLoosen(args, root)?.id, 'r1', args.join(' '));
    const command = `nsit ${args.map((arg) => `'${arg.replace(/'/g, "'\\''")}'`).join(' ')}`;
    const out = hook('pre-tool-use.js', { cwd: root, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
    assert.equal(decision(out), 'ask', command);
  }
  // Even once approved, a condition already met does not end the rule.
  for (const args of attempts.filter((one) => !one.join(' ').includes('2099'))) {
    nsit(root, ...args);
    start(root);
    assert.equal(rule(root).status, 'active', args.join(' '));
    assert.equal(decision(preEdit(root, 'src/reports/monthly.js')), 'deny', args.join(' '));
  }
});

test('saving the same condition again keeps what was seen of it', () => {
  const root = repo();
  nsit(root, 'add', 'Use the old API until `NEW_API.md` exists.', '--until', 'file-exists:NEW_API.md');
  write(root, 'NEW_API.md');
  nsit(root, 'add', 'Use the old API until `NEW_API.md` exists.', '--until', 'file-exists:NEW_API.md');
  assert.equal(rule(root).untilSeen.state, 'waiting');
  assert.equal(check(root).ended.length, 1);
});

// --- files and dates ---

test('a file condition on a blocking rule counts only once committed', () => {
  const root = repo();
  commit(root, 'legacy.js');
  save(root, 'file-gone:legacy.js');
  fs.rmSync(path.join(root, 'legacy.js'));
  assert.equal(check(root).ended.length, 0, 'removal not committed');
  git(root, 'commit', '-qam', 'drop legacy');
  assert.equal(check(root).ended.length, 1);

  const other = repo();
  save(other, 'file-exists:done.md');
  write(other, 'done.md');
  assert.equal(check(other).ended.length, 0, 'untracked');
  git(other, 'add', 'done.md');
  git(other, 'commit', '-qm', 'done');
  assert.equal(check(other).ended.length, 1);
});

test('a file that this branch never had does not count as removed', () => {
  const root = repo();
  git(root, 'branch', 'older');
  commit(root, 'legacy.js');
  save(root, 'file-gone:legacy.js');
  git(root, 'stash', '-qu');
  git(root, 'switch', '-q', 'older');
  git(root, 'stash', 'pop', '-q');
  const { ended, open } = check(root);
  assert.equal(ended.length, 0);
  assert.equal(open[0].met, 'unknown');
});

test('a reminder-only rule needs no commit, and a file already there never ends it', () => {
  const root = repo();
  nsit(root, 'add', 'Keep the notes short.', '--until', 'file-exists:done.md');
  write(root, 'done.md');
  assert.equal(check(root).ended.length, 1);
  assert.match(nsit(root, 'add', 'Name tests clearly.', '--until', 'file-exists:done.md'), /ALREADY MET/);
  assert.equal(check(root).ended.length, 0);
});

test('a date holds through that day, and an impossible date is refused', () => {
  const root = repo();
  const day = (offset) => {
    const date = new Date(Date.now() + offset * 86400000);
    const two = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  };
  nsit(root, 'add', 'Freeze the API.', '--until', `date:${day(0)}`);
  assert.equal(check(root).ended.length, 0);
  // The day after: the same rule, saved while the date was still ahead.
  const store = openStore(root);
  store.find('r1').until.value = day(-1);
  store.save();
  assert.equal(check(root).ended.length, 1);
  assert.match(nsit(root, 'add', 'Freeze the schema.', '--until', 'date:2026-02-31'), /--until is/);
});

test('--reopen brings an ended rule back, without its condition', () => {
  const root = repo();
  nsit(root, 'add', 'Keep the notes short.', '--until', 'file-exists:done.md');
  write(root, 'done.md');
  check(root);
  assert.match(nsit(root, 'update', 'r1', '--reopen'), /Updated/);
  assert.equal(rule(root).status, 'active');
  assert.equal(rule(root).until, null);
  assert.equal(check(root).ended.length, 0);
});

// --- CLAUDE.md lines with a condition ---

test('narrow wordings in CLAUDE.md give an end condition, others do not', () => {
  const is = (text, type, value) => assert.deepEqual(spotUntil(text), { type, value }, text);
  is("Don't touch `src/reports/` until branch redesign is merged.", 'branch-merged', 'redesign');
  is('Freeze it until the `feature/x` branch is merged.', 'branch-merged', 'feature/x');
  is('Freeze it until `redesign` is merged', 'branch-merged', 'redesign');
  is('Keep the shim until `src/new.js` exists.', 'file-exists', 'src/new.js');
  is('Keep the shim until `src/old.js` is deleted.', 'file-gone', 'src/old.js');
  is('No deploys until 2026-12-20.', 'date', '2026-12-20');
  for (const text of [
    'Retry until it works.',
    'Wait until the branch is merged.',
    'Use pnpm. Do not deploy until branch x is merged.',
    'Poll until `ready` is true.',
    'Hold until `a.js` exists or until 2026-12-20.',
  ]) assert.equal(spotUntil(text), null, text);
});

test('an imported CLAUDE.md line ends by its condition, and CLAUDE.md is left for the person', () => {
  const text = "- Don't touch `src/reports/` until branch redesign is merged.\n- Keep functions small.\n";
  const root = repo({ claudeMd: text });
  withBranch(root);
  start(root);
  git(root, 'merge', '--no-edit', '-q', 'redesign');
  const brief = start(root);
  assert.match(brief, /ENDED just now[\s\S]*line 1 of CLAUDE\.md[\s\S]*only after they say yes/);
  assert.equal(rule(root).status, 'ended');
  assert.equal(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), text);
  start(root);
  assert.equal(openStore(root).rules.length, 2, 'not imported again');
});

// --- stale paths ---

const LINES = `# notes

- Money helpers live in \`src/money.js\`.
- Format dates with the helpers in \`src/dates.js\`.
- The \`/health\` route returns \`application/json\`, logged with \`console.log\` in \`Node.js\`.
- Never commit \`.env\` or \`dist/bundle.js\`.
- Never create a \`legacy/\` folder.
- Branches are named \`feature/name\`.
- Keep the shim until \`src/new.js\` exists.
`;

function staleProject() {
  const root = repo({ claudeMd: LINES });
  commit(root, '.gitignore', '.env\ndist/\n');
  commit(root, 'src/money.js', 'export const toCents = (amount) => Math.round(amount * 100);\n');
  commit(root, 'src/format.js');
  return root;
}

test('a moved or missing path is flagged with its line, and other backticked words are not', () => {
  const root = staleProject();
  start(root);
  assert.deepEqual(staleRefs(openStore(root)).map((one) => one.ref), ['src/dates.js']);
  git(root, 'mv', 'src/money.js', 'src/currency.js');
  git(root, 'commit', '-qm', 'rename');
  const found = staleRefs(openStore(root));
  assert.deepEqual(found.map((one) => [one.ref, one.renamed, one.number]), [['src/money.js', 'src/currency.js', 3], ['src/dates.js', null, 4]]);
  assert.ok(found[1].nearby.includes('src/format.js'));
  const out = startAll(root);
  assert.match(out.hookSpecificOutput.additionalContext, /line 3 of CLAUDE\.md[^\n]*src\/money\.js[^\n]*src\/currency\.js/);
  assert.match(out.hookSpecificOutput.additionalContext, /until they say yes/);
  assert.match(out.systemMessage, /src\/dates\.js/);
  assert.equal(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), LINES);
});

test('a saved rule names a path without backticks, and a rename of it is flagged', () => {
  const root = repo();
  commit(root, 'src/expenses.js');
  nsit(root, 'add', 'Route handlers belong in src/expenses.js.');
  nsit(root, 'add', 'Use and/or sparingly, pnpm/npm both appear in old docs.');
  assert.deepEqual(rule(root).refs, ['src/expenses.js']);
  assert.deepEqual(rule(root, 'r2').refs, []);
  assert.deepEqual(staleRefs(openStore(root)), []);
  git(root, 'mv', 'src/expenses.js', 'src/handlers.js');
  git(root, 'commit', '-qm', 'Move route handlers');
  const [found, ...rest] = staleRefs(openStore(root));
  assert.equal(rest.length, 0);
  assert.equal(found.rule.id, 'r1');
  assert.equal(found.ref, 'src/expenses.js');
  assert.equal(found.renamed, 'src/handlers.js');
});

test('a stale rule stays active and keeps blocking', () => {
  const root = repo();
  commit(root, 'src/generated/a.js');
  nsit(root, 'add', 'Never edit `src/generated/`.', '--deny-path', 'src/generated/');
  breakIt(root);
  git(root, 'rm', '-rq', 'src/generated');
  start(root);
  assert.equal(staleRefs(openStore(root)).length, 1);
  assert.equal(rule(root).status, 'active');
  assert.equal(decision(preEdit(root, 'src/generated/a.js')), 'deny');
  assert.match(nsit(root, 'list'), /stale: `src\/generated\/` not found/);
});

test('rewording drops the old path, and --keep-ref stops the flag', () => {
  const root = staleProject();
  start(root);
  git(root, 'mv', 'src/money.js', 'src/currency.js');
  const money = openStore(root).rules.find((one) => one.text.includes('money'));
  const said = nsit(root, 'update', money.id, '--text', 'Money helpers live in `src/currency.js`.');
  assert.match(said, /Replace line 3/);
  assert.doesNotMatch(said, /It has no check/);
  assert.deepEqual(rule(root, money.id).refs, ['src/currency.js']);

  const dates = openStore(root).rules.find((one) => one.text.includes('dates'));
  nsit(root, 'update', dates.id, '--keep-ref', 'src/dates.js');
  assert.deepEqual(staleRefs(openStore(root)), []);
});

test('the edit printed for a reworded line passes the guard, one line or two, and nothing is left stale', () => {
  for (const together of [false, true]) {
    const root = staleProject();
    start(root);
    git(root, 'mv', 'src/money.js', 'src/currency.js');
    const edits = [['money', 'Money helpers live in `src/currency.js`.'], ['dates', 'Format dates with the helpers in `src/format.js`.']].map(([word, text]) => {
      const id = openStore(root).rules.find((one) => one.text.includes(word)).id;
      const said = nsit(root, 'update', id, '--text', text);
      const [, old] = /Replace line \d+:\n(.*)\n/.exec(said);
      const [, now] = /with exactly this:\n(.*)\n/.exec(said);
      return { old_string: old, new_string: now };
    });
    const file = path.join(root, 'CLAUDE.md');
    const one = together ? [{ old_string: edits.map((e) => e.old_string).join('\n'), new_string: edits.map((e) => e.new_string).join('\n') }] : edits;
    for (const edit of one) {
      const input = { cwd: root, tool_name: 'Edit', tool_input: { file_path: file, ...edit } };
      assert.equal(decision(hook('pre-tool-use.js', { ...input, hook_event_name: 'PreToolUse' })), 'none', `together: ${together}`);
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(edit.old_string, () => edit.new_string));
      hook('post-tool-use.js', { ...input, hook_event_name: 'PostToolUse' });
    }
    start(root);
    const rules = openStore(root).rules.filter((r) => r.status === 'active');
    assert.equal(rules.filter((r) => /money|dates/i.test(r.text)).length, 2, 'one rule per line');
    assert.ok(rules.every((r) => !r.replaces));
    assert.deepEqual(staleRefs(openStore(root)), []);
  }
});

test('the stale notice asks for the missing name, and for one proposal per session', () => {
  const { staleNotice } = require('../lib/notices.js');
  const root = staleProject();
  start(root);
  const text = staleNotice(staleRefs(openStore(root)));
  assert.match(text, /names `src\/dates\.js`, which is not there/);
  assert.match(text, /name the missing file or folder/);
  assert.match(text, /Propose it once per session/);
});

test('a missing path the person chose to keep is named in the brief, so Claude does not raise it again', () => {
  const root = repo({ claudeMd: '- Format dates with the helpers in `src/dates.js`.\n' });
  git(root, 'add', 'CLAUDE.md');
  git(root, 'commit', '-qm', 'rules');
  assert.match(start(root), /names `src\/dates\.js`/);
  nsit(root, 'update', 'r1', '--keep-ref', 'src/dates.js');
  const brief = start(root);
  assert.match(brief, /The person chose to keep these as they are[^\n]*\n- "Format dates with the helpers in `src\/dates\.js`\." names `src\/dates\.js`/);
  assert.doesNotMatch(brief, /STALE: |which is not there/);
});
