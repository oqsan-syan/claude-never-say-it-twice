const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { run } = require('../lib/cli.js');
const { STORE } = require('../lib/store.js');
const { fake, env, project } = require('../fixtures.js');

function nsit(root, ...args) {
  const out = [];
  const err = [];
  const code = run(args, root, (line) => out.push(line), (line) => err.push(line));
  return { code, out: out.join('\n'), err: err.join('\n'), all: [...out, ...err].join('\n') };
}

const saved = (root) => fs.readFileSync(path.join(root, STORE), 'utf8');
const rules = (root) => JSON.parse(saved(root)).rules;

test('add saves who, when, why, where, check, until and refs', () => {
  const root = project();
  const { code } = nsit(
    root,
    'add', 'Never edit `src/generated/`, run `npm run codegen`.',
    '--who', 'Ana', '--why', 'it is overwritten',
    '--path', 'src/**', '--keyword', 'codegen',
    '--deny-path', 'src/generated/**', '--instead', 'npm run codegen',
    '--until', 'branch-merged:redesign',
  );
  assert.equal(code, 0);
  const [rule] = rules(root);
  assert.equal(rule.id, 'r1');
  assert.equal(rule.who, 'Ana');
  assert.match(rule.when, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(rule.why, 'it is overwritten');
  assert.equal(rule.origin, 'said');
  assert.deepEqual(rule.where, { paths: ['src/**'], keywords: ['codegen'] });
  assert.deepEqual(rule.check, { paths: ['src/generated/**'], command: null, instead: ['npm run codegen'] });
  assert.deepEqual(rule.until, { type: 'branch-merged', value: 'redesign' });
  assert.deepEqual(rule.refs, ['src/generated/']);
  assert.equal(rule.breaks, 0);
  assert.equal(rule.status, 'active');
});

test('who falls back to git user.name', () => {
  const root = project();
  nsit(root, 'add', 'Keep functions small.');
  assert.equal(rules(root)[0].who, 'Test Person');
  assert.match(nsit(root, 'list').out, /reminder only/);
});

test('the same rule again updates it instead of adding', () => {
  const root = project();
  nsit(root, 'add', 'Use pnpm, not npm.', '--who', 'Ana');
  const again = nsit(root, 'add', 'Please always use pnpm, not npm', '--why', 'npm rewrites the lockfile');
  assert.match(again.out, /Already known/);
  assert.equal(rules(root).length, 1);
  assert.equal(rules(root)[0].text, 'Use pnpm, not npm.');
  assert.equal(rules(root)[0].who, 'Ana');
  assert.equal(rules(root)[0].why, 'npm rewrites the lockfile');
});

test('a similar or contradicting rule is held back until Claude decides', () => {
  const root = project();
  nsit(root, 'add', 'We use pnpm here, not npm.');
  for (const sentence of ['Always use pnpm.', 'Use npm, not pnpm.']) {
    const result = nsit(root, 'add', sentence);
    assert.equal(result.code, 0);
    assert.match(result.out, /NOT SAVED yet[\s\S]*r1 /);
    assert.equal(rules(root).length, 1);
  }
  nsit(root, 'update', 'r1', '--text', 'Use npm, not pnpm.');
  assert.deepEqual(rules(root).map((rule) => rule.text), ['Use npm, not pnpm.']);
  nsit(root, 'add', 'npm scripts are listed in the README.', '--new');
  assert.equal(rules(root).length, 2);
});

test('points at CLAUDE.md lines on the same topic, outside our own section', () => {
  const claudeMd = [
    '# expense-tracker',
    '- Tests use Jest.',
    '- Keep functions small.',
    '<!-- never-say-it-twice:start -->',
    '- Jest is generated text.',
    '<!-- never-say-it-twice:end -->',
  ].join('\n');
  const root = project({ claudeMd });
  const { out } = nsit(root, 'add', 'Tests use node:test, not Jest.');
  assert.match(out, /line 2: - Tests use Jest\./);
  assert.doesNotMatch(out, /Keep functions small|generated text/);
  assert.equal(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), claudeMd);
});

test('end keeps the rule with the reason, and list hides it', () => {
  const root = project();
  nsit(root, 'add', 'Do not touch src/reports/.', '--deny-path', 'src/reports/**');
  nsit(root, 'end', 'r1', '--reason', 'redesign was merged');
  assert.equal(rules(root)[0].status, 'ended');
  assert.equal(rules(root)[0].ended.reason, 'redesign was merged');
  assert.equal(nsit(root, 'list').out, 'No rules saved.');
  assert.match(nsit(root, 'list', '--all').out, /redesign was merged/);
});

test('works from a subfolder and writes to the project root', () => {
  const root = project();
  fs.mkdirSync(path.join(root, 'src'));
  nsit(path.join(root, 'src'), 'add', 'Keep functions small.');
  assert.equal(rules(root).length, 1);
});

test('fake keys and .env values never reach the file or the output', () => {
  const root = project();
  const secrets = [...Object.values(fake), env.API_KEY, env.DB_PASSWORD];
  let output = '';
  secrets.forEach((value, i) => {
    output += nsit(root, 'add', `Service number ${i} signs in with ${value}, ask Ana.`, '--new').all;
    output += nsit(
      root, 'add', `Deploy target ${i} is documented.`, '--new',
      '--why', `because ${value} was revoked`, '--who', `Ana ${value}`,
      '--path', `src/${value}/**`, '--keyword', value, '--ref', value,
      '--deny-path', value, '--deny-command', `curl .*${value}`, '--instead', `login ${value}`,
      '--until', `file-exists:${value}`,
    ).all;
  });
  output += nsit(root, 'update', 'r1', '--why', `now ${env.API_KEY}`).all;
  output += nsit(root, 'end', 'r1', '--reason', `rotated ${env.DB_PASSWORD}`).all;
  output += nsit(root, 'list', '--all').all;

  assert.equal(rules(root).length, secrets.length * 2);
  const stored = saved(root);
  for (const value of secrets) {
    assert.ok(!stored.includes(value), 'in rules.json');
    assert.ok(!output.includes(value), 'in the output');
  }
  assert.match(stored, /\[secret\]/);
  assert.deepEqual(fs.readdirSync(path.dirname(path.join(root, STORE))), ['rules.json']);
});

test('errors never repeat what was typed', () => {
  const root = project();
  for (const args of [
    [fake.github],
    ['add', 'x', `--${fake.github}`],
    ['add', 'two', env.API_KEY],
    ['update', env.API_KEY],
    ['add', 'Run the tool.', '--deny-command', `(${env.API_KEY}`],
    ['add', 'Run the tool.', '--origin', env.API_KEY],
    ['add', 'Run the tool.', '--until', env.API_KEY],
  ]) {
    const result = nsit(root, ...args);
    assert.equal(result.code, 1);
    assert.ok(!result.all.includes(env.API_KEY) && !result.all.includes(fake.github));
  }
});

test('refuses to save when nothing but the secret is left', () => {
  const root = project();
  for (const sentence of [env.API_KEY, `Remember: ${fake.github}`]) {
    const result = nsit(root, 'add', sentence);
    assert.equal(result.code, 1);
    assert.match(result.err, /nothing is left/);
  }
  assert.ok(!fs.existsSync(path.join(root, STORE)));
});

test('a secret added to the file by hand is hidden on load and removed at the next save', () => {
  const root = project();
  nsit(root, 'add', 'Keep functions small.');
  const data = JSON.parse(saved(root));
  data.rules[0].why = `see ${fake.github}`;
  data.rules[0].extra = fake.npm;
  data.rules[0].refs = [env.API_KEY];
  fs.writeFileSync(path.join(root, STORE), JSON.stringify(data));

  const listed = nsit(root, 'list');
  assert.match(listed.err, /looks like a secret/);
  assert.ok(!listed.all.includes(fake.github) && !listed.all.includes(env.API_KEY));

  nsit(root, 'add', 'Money is stored in cents.');
  const stored = saved(root);
  for (const value of [fake.github, fake.npm, env.API_KEY]) assert.ok(!stored.includes(value));
});

test('a broken rules.json is reported and left alone', () => {
  const root = project();
  fs.mkdirSync(path.dirname(path.join(root, STORE)), { recursive: true });
  const broken = `{"rules": [ ${fake.github}`;
  fs.writeFileSync(path.join(root, STORE), broken);
  const result = nsit(root, 'add', 'Keep functions small.');
  assert.equal(result.code, 1);
  assert.match(result.err, /not valid JSON/);
  assert.ok(!result.all.includes(fake.github));
  assert.equal(saved(root), broken);
});

test('the bin/nsit script runs', () => {
  const root = project({ git: false, envFile: false });
  const bin = path.join(__dirname, '..', 'bin', 'nsit');
  execFileSync(bin, ['add', 'Keep functions small.'], { cwd: root });
  assert.match(execFileSync(bin, ['list'], { cwd: root, encoding: 'utf8' }), /r1 {2}Keep functions small\./);
  assert.equal(spawnSync(bin, ['nonsense'], { cwd: root }).status, 1);
});
