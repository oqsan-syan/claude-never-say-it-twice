// What the plugin keeps must say, in plain words, why a rule exists, where it came from and
// where it applies: a reader (a person, or a model) should not need to know the field names.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { run } = require('../lib/cli.js');
const { STORE, openStore } = require('../lib/store.js');
const { importClaudeMd } = require('../lib/claude-md.js');
const { renderSection } = require('../lib/section.js');
const { fake, project } = require('../fixtures.js');

function nsit(root, ...args) {
  const out = [];
  run(args, root, (line) => out.push(line), (line) => out.push(line));
  return out.join('\n');
}

const file = (root) => JSON.parse(fs.readFileSync(path.join(root, STORE), 'utf8'));
const git = (root, ...args) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });

test('rules.json starts with what it is, and every rule has a summary in plain words', () => {
  const root = project();
  nsit(root, 'add', 'Use pnpm, not npm.', '--who', 'Ana', '--why', 'npm rewrites the lockfile', '--deny-command', '^npm (i|install|add)\\b', '--instead', 'pnpm install');
  nsit(root, 'add', 'In test/, use the real sample DB, no mocks.', '--path', 'test/**');
  nsit(root, 'add', 'Amounts are cents in the DB and euros in the UI.', '--keyword', 'currency', '--why', 'floats gave rounding bugs');
  nsit(root, 'add', 'Leave `src/reports/` alone.', '--deny-path', 'src/reports/**', '--until', 'branch-merged:redesign');

  const data = file(root);
  assert.match(data.about, /never-say-it-twice/);
  assert.match(data.about, /why it exists, where it came from, where it applies/);
  const [pnpm, tests, currency, freeze] = data.rules;
  assert.deepEqual(Object.keys(pnpm).slice(0, 3), ['id', 'text', 'summary']);

  assert.equal(pnpm.summary.why, 'npm rewrites the lockfile.');
  assert.match(pnpm.summary.from, /^Said by Ana in a Claude Code session on \d{4}-\d{2}-\d{2}\.$/);
  assert.equal(pnpm.summary.appliesTo, 'Everywhere in this project.');
  assert.match(pnpm.summary.enforced, /`npm install`.*Not broken yet/);
  assert.equal(pnpm.summary.status, 'Active, with no end condition.');

  assert.match(tests.summary.why, /^Not given/);
  assert.match(tests.summary.appliesTo, /^Only when Claude reads, edits or runs a command on files matching `test\/\*\*`\. Left out everywhere else\.$/);
  assert.match(tests.summary.enforced, /^Reminder only/);
  assert.match(currency.summary.appliesTo, /when a message mentions "currency"/);
  assert.equal(freeze.summary.status, 'Active until branch redesign is merged, then it ends by itself.');
});

test('the summary follows the rule: a break, an end and a lesson are all said', () => {
  const root = project();
  nsit(root, 'add', 'Never edit `src/generated/`.', '--deny-path', 'src/generated/**', '--instead', 'npm run codegen');
  const store = openStore(root);
  store.rules[0].breaks = 1;
  store.save();
  assert.match(file(root).rules[0].summary.enforced, /Broken 1 time, so it is blocked now\./);

  nsit(root, 'end', 'r1', '--why', 'codegen was removed');
  assert.match(file(root).rules[0].summary.status, /^Ended on \d{4}-\d{2}-\d{2}: /);

  nsit(root, 'add', 'Run `npm run seed` before `npm test`.', '--origin', 'failure', '--why', 'the tests read the seeded sample DB');
  const lesson = file(root).rules.find((rule) => rule.origin === 'failure');
  assert.match(lesson.summary.from, /^Learned on .* when a command failed/);
  assert.match(lesson.summary.enforced, /^Reminder only/);
});

test('a summary edited by hand is not read back: the next save writes it again', () => {
  const root = project();
  nsit(root, 'add', 'Keep functions small.', '--why', 'easier to review');
  const data = file(root);
  data.rules[0].summary.why = `changed by hand ${fake.github}`;
  fs.writeFileSync(path.join(root, STORE), JSON.stringify(data));
  const store = openStore(root);
  store.save();
  const text = fs.readFileSync(path.join(root, STORE), 'utf8');
  assert.equal(file(root).rules[0].summary.why, 'easier to review.');
  assert.ok(!text.includes(fake.github));
});

test('a CLAUDE.md line takes who wrote it and when from git, never the email', () => {
  const root = project({ claudeMd: '# Project\n\n- Use tabs.\n' });
  git(root, 'add', 'CLAUDE.md');
  execFileSync('git', ['-c', 'user.name=Priya Shah', '-c', 'user.email=priya@example.com', 'commit', '-qm', 'rules'], {
    cwd: root, stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_DATE: '2026-11-02T12:00:00', GIT_COMMITTER_DATE: '2026-11-02T12:00:00' },
  });
  fs.appendFileSync(path.join(root, 'CLAUDE.md'), '- Keep functions small.\n'); // not committed

  const store = openStore(root);
  importClaudeMd(store);
  const [tabs, small] = store.rules;
  assert.equal(tabs.who, 'Priya Shah');
  assert.equal(tabs.when, '2026-11-02');
  assert.equal(small.who, '');

  const [first, second] = file(root).rules;
  assert.equal(first.summary.from, "A line of the project's CLAUDE.md, written by Priya Shah on 2026-11-02 (from git).");
  assert.match(first.summary.why, /CLAUDE\.md line states the rule without a reason/);
  assert.match(second.summary.from, /Who wrote it is not known: it was not committed\./);
  assert.ok(!fs.readFileSync(path.join(root, STORE), 'utf8').includes('example.com'));

  // Once committed, the next start fills it in.
  git(root, 'commit', '-qam', 'more rules');
  const again = openStore(root);
  importClaudeMd(again);
  assert.equal(again.rules[1].who, 'Test Person');
  assert.match(nsit(root, 'list'), /from: CLAUDE\.md, written by Priya Shah on 2026-11-02/);
});

test('a project with no git still imports CLAUDE.md, with no author', () => {
  const root = project({ claudeMd: '- Use tabs.\n', git: false });
  const store = openStore(root);
  importClaudeMd(store);
  assert.equal(store.rules[0].who, '');
  assert.match(file(root).rules[0].summary.from, /not known/);
});

test('the CLAUDE.md section says where the rules for certain files are kept', () => {
  const root = project();
  nsit(root, 'add', 'Use pnpm, not npm.', '--why', 'npm rewrites the lockfile');
  const section = renderSection(openStore(root).rules).split('\n');
  assert.equal(section[1], '## Agreed in this project');
  assert.match(section[2], /Rules for certain files or topics are kept in `\.claude\/never-say-it-twice\/rules\.json`/);
  assert.match(section[3], /^- Use pnpm, not npm\. Why: npm rewrites the lockfile\./);
});

test('a reason the rule already says is not written twice in CLAUDE.md', () => {
  const root = project();
  nsit(root, 'add', 'Tests use node:test, because Jest was too slow with ES modules.', '--why', 'Jest was too slow with ES modules.');
  nsit(root, 'add', 'Use pnpm, not npm.', '--why', 'npm rewrites the lockfile');
  const section = renderSection(openStore(root).rules);
  assert.match(section, /- Tests use node:test, because Jest was too slow with ES modules\. \(Test Person, /);
  assert.match(section, /- Use pnpm, not npm\. Why: npm rewrites the lockfile\. \(Test Person, /);
  assert.equal(file(root).rules[0].why, 'Jest was too slow with ES modules.', 'the reason itself is still kept');
});

test('a rule with an end condition says plainly that it ends by itself', () => {
  const root = project();
  const out = nsit(root, 'add', 'Leave `src/reports/` alone until 2099-01-01.', '--deny-path', 'src/reports/**', '--until', 'date:2099-01-01');
  assert.match(out, /ENDS BY ITSELF: r1 holds until 2099-01-01 is over, then it ends by itself\..*Tell the person this: they need to do nothing more\./s);
  assert.match(out, /ends by itself: until 2099-01-01 is over/);
  assert.doesNotMatch(out, /until: date/);
  assert.match(renderSection(openStore(root).rules), /\(Test Person, \d{4}-\d{2}-\d{2}\) Holds until 2099-01-01 is over\./);

  const past = nsit(root, 'add', 'Freeze `src/server.js` until 2020-01-01.', '--deny-path', 'src/server.js', '--until', 'date:2020-01-01');
  assert.match(past, /ALREADY MET/);
  assert.doesNotMatch(past, /ENDS BY ITSELF/);
});
