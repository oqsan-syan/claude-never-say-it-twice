// Step 6: rules limited to paths come up when such a file is touched, keyword rules when the
// message uses the word, a command check keeps to its path scope, and nsit can't quietly narrow it.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { run } = require('../lib/cli.js');
const { STORE, openStore } = require('../lib/store.js');
const { says } = require('../lib/scope.js');
const { project } = require('../fixtures.js');

function nsit(root, ...args) {
  const out = [];
  run(args, root, (line) => out.push(line), (line) => out.push(line));
  return out.join('\n');
}

function hook(name, input) {
  const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', name)], {
    input: JSON.stringify(input),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout ? JSON.parse(result.stdout) : null;
}

const call = (root, tool_name, tool_input, cwd = root) => ({ cwd, tool_name, tool_input });
const pre = (root, tool, input, cwd) => hook('pre-tool-use.js', { ...call(root, tool, input, cwd), hook_event_name: 'PreToolUse' });
const post = (root, tool, input, cwd) => hook('post-tool-use.js', { ...call(root, tool, input, cwd), hook_event_name: 'PostToolUse' });
const decision = (output) => output?.hookSpecificOutput?.permissionDecision || 'none';
const note = (output) => output?.hookSpecificOutput?.additionalContext || '';
const bash = (command) => ['Bash', { command }];
const rule = (root, id) => openStore(root).find(id);
const file = (root, name) => ({ file_path: path.join(root, name) });
const prompt = (root, text) => hook('user-prompt-submit.js', { cwd: root, prompt: text }).hookSpecificOutput.additionalContext;
const brief = (root) => hook('session-start.js', { cwd: root, source: 'startup' }).hookSpecificOutput.additionalContext;

function folders() {
  const root = project();
  for (const dir of ['test', 'src', 'frontend', 'backend']) fs.mkdirSync(path.join(root, dir));
  fs.writeFileSync(path.join(root, 'test', 'expenses.test.js'), '\n');
  fs.writeFileSync(path.join(root, 'src', 'server.js'), '\n');
  return root;
}

// --- rules limited to paths ---

const SHOULD = "In `test/`, start every test name with 'should'.";

test('a path rule comes up on Read, Edit, Write and Bash of a matching file, and only there', () => {
  const root = folders();
  nsit(root, 'add', SHOULD, '--path', 'test/', '--who', 'Ana', '--why', 'the report reads better');
  const touching = [
    ['Read', file(root, 'test/expenses.test.js')],
    ['Edit', { ...file(root, 'test/expenses.test.js'), old_string: 'a', new_string: 'b' }],
    ['Write', { ...file(root, 'test/new.test.js'), content: 'x' }],
    bash('cat test/expenses.test.js'),
    bash('cd test && cat expenses.test.js'),
    bash('node --test test/*.test.js'),
  ];
  for (const [tool, input] of touching) {
    const out = pre(root, tool, input);
    assert.equal(decision(out), 'none', 'it never decides anything');
    assert.match(note(out), /rules agreed for `test\//, JSON.stringify(input));
    assert.match(note(out), /start every test name with 'should'\. Why: the report reads better\. \(Ana, \d{4}-\d{2}-\d{2}\)/);
    assert.equal(/fix it now/.test(note(out)), tool === 'Edit' || tool === 'Write');
  }
  for (const [tool, input] of [
    ['Read', file(root, 'src/server.js')],
    ['Edit', { ...file(root, 'src/server.js'), old_string: 'a', new_string: 'b' }],
    bash('cat src/server.js'),
    bash('npm test'),
    bash('nsit list'),
  ]) {
    assert.doesNotMatch(note(pre(root, tool, input)), /should/, JSON.stringify(input));
  }
  assert.doesNotMatch(brief(root), /should'/, 'not in the brief');
  assert.match(brief(root), /1 more apply only to certain files: each comes up by itself/);
});

test('an ended rule does not come up, and a broken rules.json blocks nothing', () => {
  const root = folders();
  nsit(root, 'add', SHOULD, '--path', 'test/');
  nsit(root, 'end', 'r1');
  assert.equal(pre(root, 'Read', file(root, 'test/expenses.test.js')), null);
  fs.writeFileSync(path.join(root, STORE), '{ not json');
  assert.equal(pre(root, 'Read', file(root, 'test/expenses.test.js')), null);
  assert.doesNotMatch(prompt(root, 'run the tests'), /agreed on what/);
});

// --- keyword rules ---

test('a keyword rule comes back from the message, stays in the brief, and the message is not kept', () => {
  const root = folders();
  nsit(root, 'add', 'Ask Ana before a deploy.', '--keyword', 'deploy');
  const text = prompt(root, 'Can you Deploy this? zebra');
  assert.match(text, /agreed on what this message is about[\s\S]*Ask Ana before a deploy\./);
  assert.match(text, /^never-say-it-twice: A message that only states a rule is not a task/, 'the reminder is still first');
  assert.doesNotMatch(text, /zebra/);
  assert.doesNotMatch(prompt(root, 'Publish the redeployment notes'), /Ask Ana/);
  assert.match(brief(root), /Ask Ana before a deploy\..*Topic: deploy\./);
  assert.doesNotMatch(fs.readFileSync(path.join(root, STORE), 'utf8'), /zebra/);

  assert.ok(says('Two DEPLOYS today', 'deploy'));
  assert.ok(says('the release  notes, please', 'release notes'));
  assert.ok(says('what about c++ here', 'c++'));
  assert.ok(!says('deployment', 'deploy') && !says('anything', '  '));
});

// --- a command check and its scope ---

const NPM = '^npm (i|install|add)\\b';

// Breaks the rule once in the folder where it applies, so that it is now blocking.
function brokenOnce(root, ...scope) {
  nsit(root, 'add', 'Use pnpm, not npm.', ...scope, '--deny-command', NPM, '--instead', 'pnpm');
  post(root, ...bash('cd frontend && npm install'));
  assert.equal(rule(root, 'r1').breaks, 1);
}

test('a command check with a path scope blocks only when run there or naming it', () => {
  const root = folders();
  brokenOnce(root, '--path', 'frontend/');
  for (const command of [
    'cd frontend && npm install',
    'cd ./frontend; npm i dayjs',
    'npm install --prefix frontend',
    'npm install ./frontend/vendor/pkg.tgz',
    '(cd frontend && npm add x)',
    "bash -c 'cd frontend && npm add x'",
    'cd frontend && echo $(npm install)',
  ]) {
    assert.equal(decision(pre(root, ...bash(command))), 'deny', command);
  }
  assert.equal(decision(pre(root, ...bash('npm install'), path.join(root, 'frontend'))), 'deny', 'the shell is already there');
  for (const command of [
    'npm install',
    'cd backend && npm install',
    'cd /tmp && npm install',
    '(cd frontend && ls); npm install',
    "bash -c 'cd frontend'; npm install",
    '(cd frontend && ls) && (npm install)',
    'cd frontend && cd .. && npm install',
    'cd frontend && npm install --prefix ../backend',
    'cd frontend && pnpm install',
  ]) {
    assert.equal(decision(pre(root, ...bash(command))), 'none', command);
    post(root, ...bash(command));
  }
  assert.equal(rule(root, 'r1').breaks, 1, 'nothing outside was counted');
  assert.match(nsit(root, 'list'), /starts with `npm i`, `npm install` or `npm add`, in `frontend\/` or on a path there\./);
});

test('when the folder cannot be told: not counted, and once blocking the person is asked', () => {
  const root = folders();
  nsit(root, 'add', 'Use pnpm, not npm.', '--path', 'frontend/', '--deny-command', NPM);
  const unclear = [
    'cd "$APP" && npm install',
    'cd $(git rev-parse --show-toplevel)/frontend && npm install',
    'cd - && npm install',
    'popd && npm install',
    'npm install --prefix "$APP"',
    'npm install --workspace web-app',
  ];
  for (const command of unclear) {
    assert.equal(decision(pre(root, ...bash(command))), 'none', `${command}: not broken yet`);
    assert.equal(post(root, ...bash(command)), null, command);
  }
  assert.equal(rule(root, 'r1').breaks, 0);

  post(root, ...bash('cd frontend && npm install'));
  for (const command of unclear) {
    const out = pre(root, ...bash(command));
    assert.equal(decision(out), 'ask', command);
    assert.match(out.hookSpecificOutput.permissionDecisionReason, /folder this command runs in can't be told.*rule r1/s);
    post(root, ...bash(command)); // approved: it ran, and still is not counted
  }
  assert.equal(rule(root, 'r1').breaks, 1);
  assert.equal(decision(pre(root, ...bash('cd "$APP" && cd ' + path.join(root, 'backend') + ' && npm install'))), 'none', 'known again');
  assert.equal(decision(pre(root, ...bash('cd "$APP" && pnpm install'))), 'none', 'not the forbidden command');
});

test('a command rule with only keywords, or no scope at all, blocks everywhere', () => {
  for (const scope of [['--keyword', 'dependency'], []]) {
    const root = folders();
    brokenOnce(root, ...scope);
    for (const command of ['npm install', 'cd backend && npm install', 'cd /tmp && npm install', 'cd "$APP" && npm install']) {
      assert.equal(decision(pre(root, ...bash(command))), 'deny', `${scope} ${command}`);
    }
  }
});

test('a path check is not changed by the rule scope', () => {
  const root = folders();
  nsit(root, 'add', 'Never edit `src/server.js` from the frontend work.', '--path', 'frontend/', '--deny-path', 'src/server.js');
  post(root, 'Edit', { ...file(root, 'src/server.js'), old_string: 'a', new_string: 'b' });
  assert.equal(decision(pre(root, 'Edit', { ...file(root, 'src/server.js'), old_string: 'a', new_string: 'b' })), 'deny');
});

// --- narrowing or loosening a blocking rule ---

function asks(root, command) {
  const before = fs.readFileSync(path.join(root, STORE), 'utf8');
  const out = pre(root, ...bash(command));
  assert.equal(fs.readFileSync(path.join(root, STORE), 'utf8'), before, `looking at ${command} writes nothing`);
  return decision(out);
}

test('nsit add cannot narrow or loosen a blocking rule without the person being asked', () => {
  const root = folders();
  brokenOnce(root);
  const same = "nsit add 'Use pnpm, not npm.'";
  for (const flags of [
    "--instead 'npm install'",
    "--deny-command '^npm ci\\b'",
    "--deny-path 'package-lock.json' --deny-command '^npm add\\b'",
    '--until date:2020-01-01',
    '--origin claude-md',
  ]) {
    assert.equal(asks(root, `${same} ${flags}`), 'ask', flags);
    assert.equal(asks(root, `echo ok && ${same} ${flags}`), 'ask', `chained: ${flags}`);
  }
  assert.equal(asks(root, `FLAGS=x; ${same} $FLAGS`), 'ask', 'filled in by the shell');
  assert.equal(asks(root, `node solution/bin/nsit add 'Use pnpm, not npm.' --instead 'npm install'`), 'ask');
  // Saying it again, adding a reason, or saving another rule changes nothing that blocks.
  for (const command of [same, `${same} --why 'npm rewrites the lockfile' --keyword deps`, "nsit add 'Use dayjs.' --path 'src/'", `${same} --path 'backend/' --new`]) {
    assert.equal(asks(root, command), 'allow', command);
  }
  assert.equal(decision(pre(root, ...bash('npm install'))), 'deny', 'still blocking');
});

test('nsit update asks before a path scope or an allowed command loosens a rule; --everywhere does not', () => {
  const root = folders();
  brokenOnce(root);
  assert.equal(asks(root, "nsit update r1 --path 'frontend/'"), 'ask', 'everywhere to one folder');
  assert.equal(asks(root, "nsit update r1 --instead 'npm install'"), 'ask');
  assert.equal(asks(root, 'cd src && nsit update r1 --path=test/'), 'ask');
  assert.equal(asks(root, 'nsit update r1 --keyword deploy'), 'allow', 'keywords do not narrow blocking');

  nsit(root, 'update', 'r1', '--path', 'frontend/', '--path', 'backend/');
  assert.equal(asks(root, "nsit update r1 --path 'frontend/'"), 'ask', 'dropping a folder');
  assert.equal(asks(root, "nsit update r1 --path 'frontend/' --path 'backend/' --path 'src/'"), 'allow', 'adding one');
  assert.equal(asks(root, 'nsit update r1 --everywhere'), 'allow', 'widening');

  // A path check blocks the same files whatever the rule scope is.
  nsit(root, 'add', 'Never edit `src/server.js`.', '--deny-path', 'src/server.js');
  assert.equal(asks(root, "nsit update r2 --path 'src/'"), 'allow');
});

test('--everywhere drops the paths and keywords', () => {
  const root = folders();
  nsit(root, 'add', SHOULD, '--path', 'test/', '--keyword', 'naming');
  assert.match(nsit(root, 'update', 'r1', '--everywhere', '--path', 'src/'), /drops the scope/);
  assert.match(nsit(root, 'add', 'Money is in cents.', '--everywhere'), /for a rule that exists/);
  const out = nsit(root, 'update', 'r1', '--everywhere');
  assert.deepEqual(rule(root, 'r1').where, { paths: [], keywords: [] });
  assert.match(out, /create .*CLAUDE\.md with your Write tool/);
  assert.match(brief(root), /start every test name/);
});
