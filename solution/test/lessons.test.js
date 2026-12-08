// Step 8: learning from a failure. A command fails, another step runs, the command passes:
// Claude is asked to save the step. Error output and secrets are never kept.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { run } = require('../lib/cli.js');
const { STORE, openStore } = require('../lib/store.js');
const { summary, kindOf, stepsOf, outputVerdict, stateFile } = require('../lib/lessons.js');
const { fake, project } = require('../fixtures.js');

const STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'nsit-state-'));
process.env.NSIT_STATE_DIR = STATE; // inherited by the hooks spawned below

function nsit(root, ...args) {
  const out = [];
  const code = run(args, root, (line) => out.push(line), (line) => out.push(line));
  return { code, text: out.join('\n') };
}

function hook(name, input) {
  const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', name)], { input: JSON.stringify(input), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout ? JSON.parse(result.stdout) : null;
}

let sessions = 0;
// One session of Bash and Edit calls, as Claude Code reports them after they ran.
function session(root) {
  const id = `test-session-${process.pid}-${++sessions}`;
  const send = (event, tool_name, tool_input, extra = {}) => {
    const output = hook('post-tool-use.js', { session_id: id, cwd: root, hook_event_name: event, tool_name, tool_input, ...extra });
    return output?.hookSpecificOutput?.additionalContext || '';
  };
  return {
    id,
    file: () => stateFile(id),
    fail: (command, extra = {}) => send('PostToolUseFailure', 'Bash', { command }, { error: `Exit code 1\n${ERROR_OUTPUT(root)}`, is_interrupt: false, ...extra }),
    pass: (command, stdout = '') => send('PostToolUse', 'Bash', { command }, { tool_response: { stdout, stderr: '', interrupted: false } }),
    edit: (file) => send('PostToolUse', 'Edit', { file_path: path.join(root, file), old_string: 'a', new_string: 'b' }, { tool_response: {} }),
  };
}

// What the test project's `npm test` prints without the seed step, with this folder's paths.
const ERROR_OUTPUT = (root) => `> expense-tracker@1.0.0 test
> node --test

✖ lists expenses by category (0.8ms)
✔ formats an amount (0.1ms)
ℹ tests 6
ℹ pass 4
ℹ fail 2

✖ failing tests:

test at test/expenses.test.js:12:1
✖ lists expenses by category (0.8ms)
  Error: ENOENT: no such file or directory, open '${root}/data/sample-db.json'
      at Object.readFileSync (node:fs:441:20)
      at TestContext.<anonymous> (file://${root}/test/expenses.test.js:14:30) {
    errno: -2,
    code: 'ENOENT',
    syscall: 'open',
    path: '${root}/data/sample-db.json'
  }`;
const PASSING = `✔ lists expenses by category (0.9ms)
✔ formats an amount (0.1ms)
ℹ tests 6
ℹ suites 0
ℹ pass 6
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 81.2`;
const lastLines = (text, n) => text.split('\n').slice(-n).join('\n');

const ask = /nsit add --origin failure/;

test('commands are reduced to a kind and a few plain words', () => {
  assert.equal(kindOf(['npm', 'run', 'test']), 'npm test');
  assert.equal(kindOf(['npm', 't']), 'npm test');
  assert.equal(kindOf(['npm', 'test', '--', '--grep', 'x']), 'npm test');
  assert.equal(kindOf(['pnpm', 'run', 'seed']), 'pnpm seed');
  assert.equal(kindOf(['node', '--test', 'test/a.test.js']), 'node --test');
  assert.equal(summary(['npm', 'run', 'seed']), 'npm run seed');
  assert.equal(summary(['/usr/local/bin/make', 'db']), 'make db');
});

test('flags and the values after them are dropped: `-p hunter2` leaves nothing behind', () => {
  assert.equal(summary(['mysql', '-u', 'root', '-p', 'hunter2', 'expenses']), 'mysql expenses');
  assert.equal(summary(['mysql', '-phunter2', '--password=hunter2', 'expenses']), 'mysql expenses');
  assert.equal(summary(['curl', '-H', 'Authorization: Bearer abc', 'https://example.com']), 'curl');
  const clean = openStore(project()).clean;
  assert.equal(summary(['deploy', fake.github], clean), 'deploy');
});

test('the steps of a command, and whether its exit code is theirs', () => {
  const root = project();
  const of = (command) => {
    const { steps, masked } = stepsOf(command, root, root);
    return { steps: steps.map((entry) => entry.name), masked };
  };
  assert.deepEqual(of('cd sub && npm test'), { steps: ['npm'], masked: false });
  assert.deepEqual(of('npm test 2>&1'), { steps: ['npm'], masked: false });
  assert.deepEqual(of('npm test 2>&1 | tail -20'), { steps: ['npm'], masked: true });
  assert.deepEqual(of('npm test || true'), { steps: ['npm'], masked: true });
  assert.deepEqual(of('npm test; echo done'), { steps: ['npm'], masked: true });
  assert.deepEqual(of('grep -r seed src'), { steps: [], masked: false });
  assert.deepEqual(of('nsit list'), { steps: [], masked: false });
});

test('what a piped command printed tells failed, passed or unknown', () => {
  const failing = ERROR_OUTPUT('/x');
  assert.equal(outputVerdict(lastLines(failing, 20)), 'failed');
  assert.equal(outputVerdict(lastLines(failing, 10)), 'failed'); // only the error object is left
  assert.equal(outputVerdict(lastLines(failing, 3)), 'unknown'); // nothing to tell by
  assert.equal(outputVerdict(lastLines(PASSING, 5)), 'passed');
  assert.equal(outputVerdict('TAP version 13\nok 1 - a\nnot ok 2 - b\n# fail 1'), 'failed');
  assert.equal(outputVerdict('Tests:       1 failed, 5 passed, 6 total'), 'failed');
  assert.equal(outputVerdict('Tests:       6 passed, 6 total'), 'passed');
  assert.equal(outputVerdict('  5 passing (20ms)\n  1 failing'), 'failed');
  assert.equal(outputVerdict('===== 2 failed, 4 passed in 0.12s ====='), 'failed');
  assert.equal(outputVerdict('===== 6 passed in 0.12s ====='), 'passed');
  assert.equal(outputVerdict('npm error code ELIFECYCLE'), 'failed');
});

test('fail, then another step, then pass: Claude is asked to save the step, once', () => {
  const root = project();
  const s = session(root);
  assert.equal(s.fail('npm test'), '');
  assert.ok(fs.existsSync(s.file()));
  assert.equal(s.pass('npm run seed'), '');
  const said = s.pass('npm test');
  assert.match(said, ask);
  assert.match(said, /Run `npm run seed` before `npm test`/);
  assert.match(said, /reminder only/);
  assert.doesNotMatch(said, /ENOENT|sample-db|Error/);
  assert.ok(!fs.existsSync(s.file()), 'the note is removed once nothing is open');
  assert.equal(s.pass('npm test'), '', 'asked once');
});

test('the step and the command in one call count too', () => {
  const s = session(project());
  s.fail('npm test');
  assert.match(s.pass('npm run seed && npm test'), /Run `npm run seed` before `npm test`/);
});

test('npm, pnpm and yarn running the same package.json script are one command; installing is not', () => {
  const root = project();
  const scripts = { test: 'node --test', seed: 'node seed.js', install: 'x', add: 'x', remove: 'x' }; // even as script names
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts }));
  for (const other of ['pnpm', 'yarn']) {
    const s = session(root);
    s.fail('npm test');
    const note = s.pass(`${other} run seed && ${other} test`);
    assert.match(note, ask);
    assert.ok(note.includes(`Run \`${other} run seed\` before \`${other} test\`.`), note);
  }

  for (const [failed, passed] of [['npm install', 'pnpm install'], ['npm add dayjs', 'pnpm add dayjs'], ['npm remove dayjs', 'yarn remove dayjs'], ['npm run lint', 'pnpm lint']]) {
    const s = session(root);
    s.fail(failed);
    s.pass('npm run seed');
    assert.equal(s.pass(passed), '', `${failed}, then ${passed}`);
  }
});

test('a rerun that passes with nothing in between is not a lesson', () => {
  const s = session(project());
  s.fail('npm test');
  assert.equal(s.pass('npm test'), '');
});

test('a code fix is not a lesson: only edits in between', () => {
  const root = project();
  fs.writeFileSync(path.join(root, 'money.js'), 'a');
  const s = session(root);
  s.fail('npm test');
  s.edit('money.js');
  assert.equal(s.pass('npm test'), '');
});

test('read-only commands, failed commands and nsit in between are not steps', () => {
  const s = session(project());
  s.fail('npm test');
  s.pass('git status');
  s.pass('cat package.json | head');
  s.fail('npm run lint');
  s.pass("nsit list");
  assert.equal(s.pass('npm test'), '');
});

test('read-only git commands are not steps, and the line offered names the last step', () => {
  const s = session(project());
  s.fail('npm test');
  s.pass('git check-ignore data');
  s.pass('npm install');
  s.pass('npm run seed');
  const said = s.pass('npm test');
  assert.match(said, /Run in between: `npm install` and `npm run seed`\./);
  assert.match(said, /'Run `npm run seed` before `npm test`\.'/);
});

test('the ask says it comes from the plugin, and the session brief says such notes come', () => {
  const s = session(project());
  s.fail('npm test');
  s.pass('npm run seed');
  assert.match(s.pass('npm test'), /a note from the never-say-it-twice plugin's hook, not from the command's output/);
  const { INSTRUCTIONS } = require('../lib/brief.js');
  assert.match(INSTRUCTIONS, /LESSONS:.*adds a note after that command's result/);
  assert.doesNotMatch(INSTRUCTIONS, /npm run seed/, 'the brief must not give the test project its answer');
});

test('when files were also edited, the ask says so', () => {
  const root = project();
  fs.writeFileSync(path.join(root, 'money.js'), 'a');
  const s = session(root);
  s.fail('npm test');
  s.pass('npm install');
  s.edit('money.js');
  const said = s.pass('npm test');
  assert.match(said, /Files were also edited 1 time/);
  assert.match(said, /If the fix was a code change/);
});

test('failures that teach nothing are not noted', () => {
  const s = session(project());
  s.fail('grep -r nothing src');
  s.fail('npm test', { is_interrupt: true });
  s.fail('npm run seed && npm test'); // which one failed?
  assert.ok(!fs.existsSync(s.file()));
});

test('no ask when a rule already names the step', () => {
  const root = project();
  nsit(root, 'add', 'Run `npm run seed` before the tests.');
  const s = session(root);
  s.fail('npm test');
  s.pass('npm run seed');
  assert.equal(s.pass('npm test'), '');
});

test('an old failure expires', () => {
  const s = session(project());
  s.fail('npm test');
  s.pass('npm run seed');
  for (let i = 0; i < 30; i++) s.pass(`touch f${i}`);
  assert.equal(s.pass('npm test'), '');
});

test('a failure hidden by a pipe is noticed from what it printed', () => {
  const root = project();
  const s = session(root);
  s.pass('npm test 2>&1 | tail -20', lastLines(ERROR_OUTPUT(root), 20));
  assert.ok(fs.existsSync(s.file()), 'noted as a failure');
  s.pass('npm run seed');
  assert.match(s.pass('npm test 2>&1 | tail -5', lastLines(PASSING, 5)), /Run `npm run seed` before `npm test`/);
});

test('a piped run that shows nothing either way neither starts nor ends a failure', () => {
  const root = project();
  const s = session(root);
  s.pass('npm test | tail -3', lastLines(ERROR_OUTPUT(root), 3));
  assert.ok(!fs.existsSync(s.file()));
  s.fail('npm test');
  s.pass('npm run seed');
  assert.equal(s.pass('npm test | tail -1', 'done'), '');
  assert.match(s.pass('npm test'), ask);
});

test('the note of a failure holds no error output, no flag values and no secrets', () => {
  const root = project();
  const s = session(root);
  s.fail(`mysql -u root -p hunter2 expenses --token ${fake.github}`);
  s.pass('npm run seed -p hunter2');
  s.pass(`deploy ${fake.github} --key ${fake.stripe}`);
  s.pass('npm test');
  s.fail('npm test');
  const kept = fs.readFileSync(s.file(), 'utf8');
  for (const value of ['hunter2', fake.github, fake.stripe, 'ENOENT', 'sample-db', root, 'Error']) {
    assert.ok(!kept.includes(value), `not kept: ${value}`);
  }
  assert.match(kept, /mysql expenses/);
  assert.equal((fs.statSync(s.file()).mode & 0o777).toString(8), '600');
});

test('SessionEnd removes the note; SessionStart removes notes a day old', () => {
  const root = project();
  const s = session(root);
  s.fail('npm test');
  assert.ok(fs.existsSync(s.file()));
  hook('session-end.js', { session_id: s.id, cwd: root, hook_event_name: 'SessionEnd', reason: 'other' });
  assert.ok(!fs.existsSync(s.file()));

  const old = session(root);
  old.fail('npm test');
  const fresh = session(root);
  fresh.fail('npm test');
  const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  fs.utimesSync(old.file(), twoDaysAgo, twoDaysAgo);
  hook('session-start.js', { session_id: 'other', cwd: root, source: 'startup', hook_event_name: 'SessionStart' });
  assert.ok(!fs.existsSync(old.file()));
  assert.ok(fs.existsSync(fresh.file()));
});

test('a lesson is reminder only: it can never get a check', () => {
  const root = project();
  const lesson = "Run `npm run seed` before `npm test`.";
  for (const check of [['--deny-command', '^npm test\\b'], ['--deny-path', 'data/**'], ['--instead', 'npm run seed']]) {
    const refused = nsit(root, 'add', lesson, '--origin', 'failure', ...check);
    assert.equal(refused.code, 1);
    assert.match(refused.text, /reminder only/);
  }
  assert.equal(nsit(root, 'add', lesson, '--origin', 'failure', '--why', 'the tests read the sample DB').code, 0);
  const id = openStore(root).rules[0].id;
  assert.match(nsit(root, 'list').text, /reminder only/);

  assert.equal(nsit(root, 'update', id, '--deny-command', '^npm test\\b').code, 1);
  assert.equal(nsit(root, 'update', id, '--deny-path', 'data/**').code, 1);
  assert.equal(nsit(root, 'add', lesson, '--deny-command', '^npm test\\b').code, 1, 'not by repeating it either');
  assert.equal(openStore(root).rules[0].check, null);

  // A checked rule can't be turned into a lesson, and a hand-written check on one is dropped.
  const checked = nsit(root, 'add', 'Never edit `src/generated/`.', '--deny-path', 'src/generated/**', '--new');
  assert.equal(checked.code, 0, checked.text);
  const checkedId = openStore(root).rules.find((rule) => rule.check).id;
  assert.equal(nsit(root, 'update', checkedId, '--origin', 'failure').code, 1);
  const file = path.join(root, STORE);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  data.rules[0].check = { paths: ['data/**'], command: null, instead: [] };
  fs.writeFileSync(file, JSON.stringify(data));
  assert.equal(openStore(root).find(id).check, null);
});

test('a lesson that repeats a rule with a check joins it, and the check stays', () => {
  const root = project();
  nsit(root, 'add', 'Never edit `src/generated/`, run `npm run codegen`.', '--deny-path', 'src/generated/**');
  const out = nsit(root, 'add', 'Never edit `src/generated/`, run `npm run codegen`.', '--origin', 'failure');
  assert.equal(out.code, 0, out.text);
  const [rule] = openStore(root).rules;
  assert.deepEqual(rule.check.paths, ['src/generated/**']);
  assert.equal(rule.origin, 'said');
});

test('a lesson with error output in it is refused', () => {
  const root = project();
  const tries = [
    ["Run `npm run seed` before `npm test`: ENOENT on data/sample-db.json."],
    ['Run `npm run seed` before `npm test`.', '--why', "Error: no such file or directory, open 'data/sample-db.json'"],
    ['Run `npm run seed` first.', '--why', 'at TestContext.<anonymous> (test/expenses.test.js:14:30)'],
    [`Run \`npm run seed\` before tests, they read ${root}/data/sample-db.json.`],
    ['Run `npm run seed` first.\n  code: something'],
  ];
  for (const args of tries) {
    const out = nsit(root, 'add', ...args, '--origin', 'failure');
    assert.equal(out.code, 1, args.join(' '));
    assert.match(out.text, /Not saved/);
  }
  assert.ok(!fs.existsSync(path.join(root, STORE)));
  // The same words from the person are not a lesson, and are kept.
  assert.equal(nsit(root, 'add', 'Mention ENOENT errors in bug reports.').code, 0);
});
