const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { run } = require('../lib/cli.js');
const { STORE } = require('../lib/store.js');
const { START, END, currentSection } = require('../lib/section.js');
const { KEEP_CODE } = require('../lib/brief.js');
const { creditedNames } = require('../lib/who.js');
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

const rules = (root) => JSON.parse(fs.readFileSync(path.join(root, STORE), 'utf8')).rules;
const whoOf = (sentence, who, ...more) => {
  const root = project();
  const out = nsit(root, 'add', sentence, '--who', who, ...more);
  return { who: rules(root)[0].who, out, root };
};

test('a person the sentence only says to go to is not saved as who', () => {
  for (const sentence of [
    'The database password is [secret]; ask Ana before changing it.',
    'Tell Ana when the schema changes.',
    'Check with Ana before a release.',
    'Before asking Ana, read the notes.',
  ]) {
    const { who, out } = whoOf(sentence, 'Ana');
    assert.equal(who, 'Test Person', sentence);
    assert.match(out, /--who 'Ana' was left out/);
  }
});

test('a person who decided or approves is kept as who', () => {
  for (const sentence of [
    'Use pnpm, not npm.',
    'Ana decided we use pnpm.',
    'Schema changes need approval from Ana.',
    'Ana said to ask Ana before a release.',
    'Ask Anabel before a release.',
  ]) {
    const { who, out } = whoOf(sentence, 'Ana');
    assert.equal(who, 'Ana', sentence);
    assert.doesNotMatch(out, /left out/);
  }
  assert.equal(whoOf('Ask Ana before a release.', 'Ana', '--why', 'Ana decided it').who, 'Ana');
});

test('update --who is taken as given, and a repeated add does not take it away', () => {
  const sentence = 'Ask Ana before a release.';
  const { root } = whoOf(sentence, 'Ana');
  nsit(root, 'update', 'r1', '--who', 'Ana');
  assert.equal(rules(root)[0].who, 'Ana');
  nsit(root, 'add', sentence, '--who', 'Ana');
  assert.equal(rules(root)[0].who, 'Ana');
});

test('the brief says --who is everyone the remark credits, and not a person only mentioned', () => {
  const text = brief(project());
  assert.match(text, /--who is everyone the remark credits with the rule/);
  assert.match(text, /--who 'Lena, me'/);
  assert.match(text, /A person who is only mentioned gets none/);
  assert.doesNotMatch(text, /When in doubt, leave it out/);
});

test('"me" in --who is the git user, and several names are saved as a list', () => {
  assert.equal(whoOf('Money is stored in cents.', 'Marco, me').who, 'Marco and Test Person');
  assert.equal(whoOf('Keep the plain http server.', 'Ana and I').who, 'Ana and Test Person');
  assert.equal(whoOf('Releases happen on Tuesdays.', 'Ana, Ben & me').who, 'Ana, Ben and Test Person');
  assert.equal(whoOf('Releases happen on Tuesdays.', 'me').who, 'Test Person');
  assert.equal(whoOf('Releases happen on Tuesdays.', 'Me, me, we').who, 'Test Person');
});

test('in a list, only the name the sentence says to go to is dropped', () => {
  const { who, out } = whoOf('Ask Priya before changing the schema.', 'Priya, me');
  assert.equal(who, 'Test Person');
  assert.match(out, /--who 'Priya' was left out/);
  assert.equal(whoOf('Ask Priya before changing the schema.', 'Lena, Priya').who, 'Lena');
});

test('update --who turns "me" into the git user and keeps every name', () => {
  const { root } = whoOf('Ask Priya before changing the schema.', 'me');
  nsit(root, 'update', 'r1', '--who', 'Priya, me');
  assert.equal(rules(root)[0].who, 'Priya and Test Person');
});

const credited = (message) => creditedNames(message);

test('a message that credits a person is found, with "I" or "we" as the person typing', () => {
  const cases = [
    ['And FYI, Marco and I agreed last week that money is always stored as integer cents.', ['Marco'], true],
    ["Nah, let's not. Ana says it's not worth it for four routes.", ['Ana'], false],
    ['Ana decided we use pnpm, not npm.', ['Ana'], false],
    ['Lena from the core team decided this library gets no new runtime dependencies.', ['Lena'], false],
    ['Ana, our lead, insisted on tabs.', ['Ana'], false],
    ['Ana and Ben both agreed on Tuesdays.', ['Ana', 'Ben'], false],
    ['We keep the old API, according to Omar.', ['Omar'], false],
    ["It was Ana's call to drop Fastify.", ['Ana'], false],
    ['Ana confirmed the pnpm thing.', ['Ana'], false],
    ['Me and Lena decided to use tabs.', ['Lena'], true],
    ['Monday, Ana decided to freeze the reports.', ['Ana'], false],
  ];
  for (const [message, names, me] of cases) assert.deepEqual(credited(message), { names, me }, message);
});

test('a person only to go to, one who only suggested, or a team or pronoun is not credited', () => {
  for (const message of [
    'Ask Priya before changing anything in schema/, she owns the migrations.',
    'Priya owns billing.',
    'Ana suggested we use Prettier, but we rejected it.',
    'We decided to use tabs.',
    'Everyone agreed on tabs.',
    'The team says no.',
    'Check with Ana, she said it is fine.',
    'Use pnpm, not npm.',
    'In test/, start every test name with should.',
  ]) {
    assert.deepEqual(credited(message).names, [], message);
  }
});

test('the reminder names the people a message credits, on the same one line', () => {
  const marco = hook('user-prompt-submit.js', { prompt: 'Marco and I agreed that money is stored in cents.' }).additionalContext;
  assert.ok(!marco.includes('\n'));
  assert.match(marco, /This message credits Marco: if you save a rule from it, give --who 'Marco, me'/);
  const ana = hook('user-prompt-submit.js', { prompt: "Nah, let's not. Ana says it's not worth it." }).additionalContext;
  assert.match(ana, /give --who 'Ana', or --who 'Ana, me' if the person typing decided too/);
  const decided = hook('user-prompt-submit.js', { prompt: 'By the way, Ana decided we use pnpm, not npm.' }).additionalContext;
  assert.match(decided, /give --who 'Ana'\. /);
  assert.doesNotMatch(decided, /'Ana, me'/);
  const priya = hook('user-prompt-submit.js', { prompt: 'Ask Priya before changing schema/.' }).additionalContext;
  assert.doesNotMatch(priya, /credits/);
});

test('"approval from Ana" keeps her name: she is the one who decides', () => {
  const { who, out } = whoOf('Schema changes need approval from Ana.', 'Ana');
  assert.equal(who, 'Ana');
  assert.doesNotMatch(out, /left out/);
});

test('the reminder sent with every message says a rule is not a request to change code', () => {
  const out = hook('user-prompt-submit.js', { prompt: 'x' }).additionalContext;
  assert.ok(out.includes(KEEP_CODE) && !out.includes('\n'));
});

test('the keep-code sentence is last in the result, after the CLAUDE.md choices', () => {
  const root = project({ claudeMd: '- Tests use Jest.\n' });
  const scoped = nsit(root, 'add', "In tests, start every test name with 'should'.", '--path', 'test/**');
  assert.match(scoped, /Do exactly one of these/);
  assert.ok(scoped.trim().endsWith(KEEP_CODE));
});

test('a rule not broken yet is described as not blocked yet, in nsit and in the brief', () => {
  const root = project();
  const out = nsit(root, 'add', 'Use pnpm, not npm install.', '--deny-command', '^npm (i|install)\\b');
  assert.match(out, /NOT blocked yet: the first break goes through with a warning/);
  assert.match(out, /don't say it is blocked: r1 is not blocked yet/);
  assert.match(brief(root), /not broken yet, so not blocked yet/);
});

test('the reminder starts by saying that a message with only a rule is not a task', () => {
  const out = hook('user-prompt-submit.js', { prompt: 'x' }).additionalContext;
  assert.ok(out.startsWith('never-say-it-twice: A message that only states a rule is not a task: save it, say what you saved, and change no code or tests.'));
});
