// The hook commands as hooks.json has them, with and without Node.js on the PATH.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { openStore } = require('../lib/store.js');
const { project } = require('../fixtures.js');

const plugin = path.join(__dirname, '..');
const { hooks } = require('../hooks/hooks.json');
const commands = Object.entries(hooks).flatMap(([event, groups]) =>
  groups.flatMap((group) => group.hooks.map((hook) => ({ event, command: hook.command }))),
);

// A PATH that has a shell and nothing else: Node stays installed, and these hooks can't find it.
const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'nsit-no-node-'));
fs.symlinkSync('/bin/sh', path.join(bare, 'sh'));
const withNode = `${path.dirname(process.execPath)}:/usr/bin:/bin`;

function shell(command, input, PATH, root = plugin) {
  return spawnSync('/bin/sh', ['-c', command], {
    input: JSON.stringify(input),
    env: { PATH, CLAUDE_PLUGIN_ROOT: root, HOME: os.homedir(), TMPDIR: os.tmpdir() },
    encoding: 'utf8',
  });
}

// A project where editing src/generated/ is blocked.
function blocking() {
  const root = project({ claudeMd: '- Never edit `src/generated/`, run `npm run codegen`.\n' });
  fs.mkdirSync(path.join(root, 'src', 'generated'), { recursive: true });
  shell(commandFor('SessionStart'), { cwd: root, source: 'startup' }, withNode);
  const store = openStore(root);
  for (const rule of store.rules) rule.breaks = 1;
  store.save();
  return root;
}

const commandFor = (event) => commands.find((entry) => entry.event === event).command;
const editIn = (root) => ({
  cwd: root,
  hook_event_name: 'PreToolUse',
  tool_name: 'Edit',
  tool_input: { file_path: path.join(root, 'src', 'generated', 'x.js'), old_string: 'a', new_string: 'b' },
});

test('every hook command goes through run.sh and names a hook that exists', () => {
  assert.equal(commands.length, 6);
  for (const { command } of commands) {
    const name = command.match(/hooks\/run\.sh" ([a-z-]+)$/)?.[1];
    assert.ok(name && fs.existsSync(path.join(plugin, 'hooks', `${name}.js`)), command);
  }
});

test('without Node nothing is blocked or printed, and only session start says why', () => {
  const root = blocking();
  const before = fs.readFileSync(path.join(root, '.claude', 'never-say-it-twice', 'rules.json'), 'utf8');
  for (const { event, command } of commands) {
    const result = shell(command, { ...editIn(root), hook_event_name: event, source: 'startup' }, bare);
    assert.equal(result.status, 0, `${event}: ${result.stderr}`);
    assert.equal(result.stderr, '', event);
    if (event !== 'SessionStart') {
      assert.equal(result.stdout, '', event);
      continue;
    }
    const output = JSON.parse(result.stdout);
    assert.deepEqual(Object.keys(output), ['systemMessage']);
    assert.match(output.systemMessage, /^never-say-it-twice needs Node\.js/);
  }
  assert.equal(fs.readFileSync(path.join(root, '.claude', 'never-say-it-twice', 'rules.json'), 'utf8'), before);
});

test('without Node the message comes on startup, resume and clear, not after a compact', () => {
  const say = (source, spaced) => {
    const input = { hook_event_name: 'SessionStart', source };
    const result = spawnSync('/bin/sh', ['-c', commandFor('SessionStart')], {
      input: JSON.stringify(input, null, spaced),
      env: { PATH: bare, CLAUDE_PLUGIN_ROOT: plugin },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  for (const source of ['startup', 'resume', 'clear']) assert.match(say(source), /needs Node\.js/, source);
  assert.equal(say('compact'), '');
  assert.equal(say('compact', 2), '');
});

test('with Node the hooks answer as before, also from a folder with spaces in its path', () => {
  const root = blocking();
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nsit with spaces ')), 'my plugin');
  fs.cpSync(plugin, copy, { recursive: true });
  for (const folder of [plugin, copy]) {
    const result = shell(commandFor('PreToolUse'), editIn(root), withNode, folder);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, 'deny');
  }
  assert.equal(shell(commandFor('PreToolUse'), editIn(root), bare, copy).stdout, '');
});
