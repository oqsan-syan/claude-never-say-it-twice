const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { test } = require('node:test');
const { isSingleNsitCommand } = require('../lib/nsit-command.js');

const safe = [
  'nsit',
  'nsit list',
  'nsit add "use pnpm, not npm" --who Ana --why "npm rewrites the lockfile"',
  "nsit add 'never edit `src/generated/`, run `npm run codegen`'",
  "nsit add 'costs $(5); a && b > c | d' --origin=said",
  "nsit add 'don'\\''t use npm'",
  'nsit add "don\'t use npm"',
  "nsit add 'line one\nline two'",
  '  nsit list  ',
];

const unsafe = [
  'nsit add x; rm -rf /tmp/x',
  'nsit add x && touch y',
  'nsit add x || touch y',
  'nsit add x | sh',
  'nsit add x & touch y',
  'nsit add x > out.txt',
  'nsit add x >> out.txt',
  'nsit add x < in.txt',
  'nsit add $(cat .env)',
  'nsit add "$(cat .env)"',
  'nsit add "`cat .env`"',
  'nsit add `cat .env`',
  'nsit add "$API_KEY"',
  'nsit add $API_KEY',
  'nsit add x\ntouch y',
  'nsit add x \\\n; touch y',
  'nsit add "a\\"; touch y; echo "',
  "nsit add \\'; touch y; \\'",
  'nsit add <(cat .env)',
  'nsit add =ls',
  'nsit add *',
  'nsit add ~/x',
  'nsit add "unterminated',
  "nsit add 'unterminated",
  'nsit-other add x',
  './nsit add x',
  'FOO=1 nsit add x',
  'echo nsit add x',
  '',
  undefined,
];

test('allows one plain nsit command', () => {
  for (const command of safe) assert.equal(isSingleNsitCommand(command), true, command);
});

test('refuses anything the shell could expand, chain or redirect', () => {
  for (const command of unsafe) assert.equal(isSingleNsitCommand(command), false, String(command));
});

test('the hook answers allow only for a safe command', () => {
  const hook = path.join(__dirname, '..', 'hooks', 'pre-tool-use.js');
  const run = (command) =>
    execFileSync(process.execPath, [hook], {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
      env: { ...process.env, NSIT_PROBE_NO_ALLOW: '' },
      encoding: 'utf8',
    });
  assert.match(run('nsit list'), /"permissionDecision":"allow"/);
  assert.equal(run('nsit list && touch y'), '');
});
