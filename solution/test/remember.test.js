const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { run } = require('../lib/cli.js');
const { STORE } = require('../lib/store.js');
const { START, END, currentSection } = require('../lib/section.js');
const { KEEP_CODE } = require('../lib/brief.js');
const { fake, env, project } = require('../fixtures.js');

function nsit(root, ...args) {
  const out = [];
  run(args, root, (line) => out.push(line), (line) => out.push(line));
  return out.join('\n');
}

function hook(name, input) {
  const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', name)], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).hookSpecificOutput;
}

const brief = (root) => hook('session-start.js', { cwd: root, source: 'startup' }).additionalContext;
const claudeMd = (root) => path.join(root, 'CLAUDE.md');
// Does what nsit asks: the section it prints is the last thing it says.
const sectionIn = (output) => output.slice(output.indexOf(START), output.indexOf(END) + END.length);

test('add prints the section to put into CLAUDE.md, and never writes the file itself', () => {
  const before = '# project\n\n- Keep functions small.\n';
  const root = project({ claudeMd: before });
  const out = nsit(root, 'add', 'Use pnpm, not npm.', '--who', 'Ana', '--why', 'npm rewrites the lockfile.');
  assert.match(out, /add this at the end of .*CLAUDE\.md with your Edit tool/);
  assert.match(sectionIn(out), /^- Use pnpm, not npm\. Why: npm rewrites the lockfile\. \(Ana, \d{4}-\d{2}-\d{2}\)$/m);
  assert.equal(fs.readFileSync(claudeMd(root), 'utf8'), before);
});

test('once the section is in CLAUDE.md nothing is asked, and a change replaces it', () => {
  const root = project({ claudeMd: '# project\n' });
  const first = nsit(root, 'add', 'Money is stored in cents.');
  fs.appendFileSync(claudeMd(root), `\n${sectionIn(first).replace(/\n/g, '\r\n')}\r\n`);
  assert.doesNotMatch(nsit(root, 'add', 'Money is stored in cents.'), /never-say-it-twice:start/);

  const second = nsit(root, 'add', 'Releases happen on Tuesdays.');
  assert.match(second, /replace the old section/);
  assert.match(sectionIn(second), /cents[\s\S]*Tuesdays/);

  nsit(root, 'end', 'r2');
  assert.match(nsit(root, 'end', 'r1'), /remove this section/);
});

test('a missing CLAUDE.md is created, and broken markers are reported', () => {
  const root = project();
  assert.match(nsit(root, 'add', 'Money is stored in cents.'), /create .*CLAUDE\.md with your Write tool/);
  fs.writeFileSync(claudeMd(root), `${START}\n- old\n`);
  assert.equal(currentSection(fs.readFileSync(claudeMd(root), 'utf8')), null);
  assert.match(nsit(root, 'add', 'Releases happen on Tuesdays.'), /markers .* are broken/);
});

test('rules limited to files stay out of CLAUDE.md and the brief', () => {
  const root = project();
  assert.doesNotMatch(nsit(root, 'add', 'Use the sample DB, no mocks.', '--path', 'test/**'), /never-say-it-twice:start/);
  assert.doesNotMatch(brief(root), /sample DB/);
  assert.match(brief(root), /1 more apply only to certain files/);
});

test('a rule limited only by a keyword is still in the brief, with its topic', () => {
  const root = project();
  nsit(root, 'add', 'Ask Ana before changing the password.', '--keyword', 'password');
  assert.match(brief(root), /Ask Ana before changing the password\..*Topic: password\./);
  assert.doesNotMatch(brief(root), /apply only to certain files/);
});

test('the brief says how to save, never to store secrets, and who agreed what and why', () => {
  const root = project();
  assert.match(brief(root), /nsit add/);
  assert.match(brief(root), /DO NOT SAVE the task itself, a one-off/);
  assert.match(brief(root), /password, key or token is never stored anywhere: not in CLAUDE\.md, not in \.claude\/never-say-it-twice\/rules\.json, not in your memory folder/);
  assert.match(brief(root), /a remark that holds one is still saved/);
  assert.doesNotMatch(brief(root), /already agreed/);

  nsit(root, 'add', 'Use pnpm, not npm.', '--who', 'Ana', '--why', 'npm rewrites the lockfile');
  nsit(root, 'add', 'Releases happen on Tuesdays.');
  nsit(root, 'end', 'r2');
  assert.match(brief(root), /Use pnpm, not npm\. Why: npm rewrites the lockfile\. \(Ana, \d{4}-\d{2}-\d{2}\)/);
  assert.doesNotMatch(brief(root), /Tuesdays/);
});

test('the brief stays under the cap, keeping the newest rules', () => {
  const root = project();
  fs.mkdirSync(path.dirname(path.join(root, STORE)), { recursive: true });
  const rules = Array.from({ length: 200 }, (_, i) => ({ id: `r${i + 1}`, text: `Screen ${i + 1} has its own colour in the style guide.` }));
  fs.writeFileSync(path.join(root, STORE), JSON.stringify({ version: 1, rules }));
  const text = brief(root);
  assert.ok(text.length <= 10000);
  assert.match(text, /Screen 200 /);
  assert.match(text, /older rules are not shown/);
});

test('no secret reaches the brief or the section', () => {
  const root = project();
  fs.mkdirSync(path.dirname(path.join(root, STORE)), { recursive: true });
  const rules = [{ id: 'r1', text: 'The release bot signs in.', why: `with ${fake.github} and ${env.API_KEY}` }];
  fs.writeFileSync(path.join(root, STORE), JSON.stringify({ version: 1, rules }));
  const text = brief(root) + nsit(root, 'add', 'Money is stored in cents.');
  assert.ok(!text.includes(fake.github) && !text.includes(env.API_KEY));
  assert.match(text, /looks like a secret/);
});

test('a broken store or bad input still gives the instructions', () => {
  const root = project();
  fs.mkdirSync(path.dirname(path.join(root, STORE)), { recursive: true });
  fs.writeFileSync(path.join(root, STORE), `{ ${fake.github}`);
  assert.match(brief(root), /Tell the person: .*not valid JSON/);
  assert.ok(!brief(root).includes(fake.github));
  assert.match(hook('session-start.js', 'not json').additionalContext, /nsit add/);
});

test('every prompt gets one line of reminder, without the prompt in it', () => {
  const out = hook('user-prompt-submit.js', { prompt: 'a prompt with a marker word' });
  assert.equal(out.hookEventName, 'UserPromptSubmit');
  assert.ok(!out.additionalContext.includes('\n') && !out.additionalContext.includes('marker word'));
});

test('the brief and nsit after saving both say that a rule is not a request to change code', () => {
  const root = project();
  assert.ok(brief(root).includes(KEEP_CODE));
  const added = nsit(root, 'add', "Start every test name with 'should'.", '--path', 'test/**');
  assert.ok(added.includes(KEEP_CODE));
  assert.ok(nsit(root, 'update', 'r1', '--why', 'they read better').includes(KEEP_CODE));
  const everywhere = nsit(root, 'add', 'Money is stored in cents.');
  assert.ok(everywhere.indexOf(KEEP_CODE) < everywhere.indexOf(START), 'the section to copy stays last');
});
