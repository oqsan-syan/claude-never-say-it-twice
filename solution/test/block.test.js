// Step 5: CLAUDE.md import, break detection, counting and blocking, and the guards around them.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { run } = require('../lib/cli.js');
const { STORE, openStore } = require('../lib/store.js');
const { items, spotCheck } = require('../lib/claude-md.js');
const { commandProblem } = require('../lib/checks.js');
const { fake, env, project } = require('../fixtures.js');

const OURS = `# expense-tracker

- Money helpers live in \`src/money.js\`.
- Format dates with the helpers in \`src/dates.js\`.
- Never edit \`src/generated/\`, run \`npm run codegen\`.
- Tests use Jest.
- Keep functions small.
`;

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
  return result.stdout ? JSON.parse(result.stdout) : null;
}

const start = (root) => hook('session-start.js', { cwd: root, source: 'startup', hook_event_name: 'SessionStart' }).hookSpecificOutput.additionalContext;
const call = (root, tool_name, tool_input) => ({ cwd: root, tool_name, tool_input });
const pre = (root, tool, input) => hook('pre-tool-use.js', { ...call(root, tool, input), hook_event_name: 'PreToolUse' });
const post = (root, tool, input) => hook('post-tool-use.js', { ...call(root, tool, input), hook_event_name: 'PostToolUse' });
const decision = (output) => output?.hookSpecificOutput?.permissionDecision || 'none';
const bash = (command) => ['Bash', { command }];
const edit = (root, file) => ['Edit', { file_path: path.join(root, file), old_string: 'a', new_string: 'b' }];

// Runs an action as Claude Code would: Pre, then (if not denied) Post.
function attempt(root, [tool, input]) {
  const before = pre(root, tool, input);
  if (decision(before) === 'deny') return { blocked: true, reason: before.hookSpecificOutput.permissionDecisionReason };
  const after = post(root, tool, input);
  return { blocked: false, decision: decision(before), after };
}

function testProject() {
  const root = project({ claudeMd: OURS });
  fs.mkdirSync(path.join(root, 'src', 'generated'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'generated', 'categories.js'), 'export default [];\n');
  fs.writeFileSync(path.join(root, 'src', 'expenses.js'), '\n');
  start(root);
  return root;
}

const rules = (root) => openStore(root).rules;
// The plain words for the src/generated/ check, as a regex source.
const GENERATED = 'Forbidden: writing to `src/generated/`\\. This rule blocks nothing else\\. The right way, never blocked: `npm run codegen`\\.';
const byText = (root, part) => rules(root).find((rule) => rule.text.includes(part));

// --- reading CLAUDE.md ---

test('our CLAUDE.md: five rules, the generated/ line with a path check and codegen as the right way', () => {
  const root = testProject();
  const imported = rules(root).filter((rule) => rule.origin === 'claude-md');
  assert.equal(imported.length, 5);
  const generated = byText(root, 'src/generated/');
  assert.deepEqual(generated.check, { paths: ['src/generated/'], command: null, instead: ['npm run codegen'] });
  assert.equal(byText(root, 'Keep functions small').check, null);
  assert.equal(byText(root, 'Tests use Jest').check, null);
  assert.deepEqual(byText(root, 'money.js').refs, ['src/money.js']);
  assert.equal(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), OURS, 'CLAUDE.md is not changed');

  start(root);
  start(root);
  assert.equal(rules(root).filter((rule) => rule.origin === 'claude-md').length, 5, 'never imported twice');
});

test('a messy CLAUDE.md: headings, code, comments, tables, tags and blank lines are skipped', () => {
  const content = fs.readFileSync(path.join(__dirname, 'fixtures', 'messy-CLAUDE.md'), 'utf8');
  const expected = [
    'This repo is the billing service. It talks to the ledger over gRPC and never to the database of another team.',
    'Do not modify `db/migrations/` or `db/schema.sql`; use `make migrate`.',
    'Never run `git push --force` on main.',
    'Prices are integers in cents, never floats.',
    'Every endpoint needs a test.',
    'Use the `Money` type for amounts.',
    'Nested: convert at the edge only.',
    "Don't call the ledger from a request handler.",
    'Feature flags live in `config/flags.yaml`.',
    'Logs go to stdout.',
    'Keep functions under 40 lines. Prefer early returns.',
  ];
  assert.deepEqual(items(content).map((item) => item.text), expected);
  assert.deepEqual(items(content.replace(/\n/g, '\r\n')).map((item) => item.text), expected, 'CRLF');

  const root = project({ claudeMd: content });
  start(root);
  const imported = rules(root).filter((rule) => rule.origin === 'claude-md');
  assert.equal(imported.length, expected.length);
  assert.ok(!imported.some((rule) => /pnpm|v1 API|vendor|bootstrap|Nested fence|make reset-db/.test(rule.text)));
  const migrations = imported.find((rule) => rule.text.includes('db/migrations/'));
  assert.deepEqual(migrations.check, { paths: ['db/migrations/', 'db/schema.sql'], command: null, instead: ['make migrate'] });
  assert.equal(imported.find((rule) => rule.text.includes('push --force')).check.command, '^git\\s+push\\s+--force\\b');
});

test('spot checks: only what the line forbids, never the command it says to run, nothing too broad', () => {
  assert.equal(spotCheck("Don't use `npm`, use `pnpm`."), null, '^npm would also stop npm test');
  assert.equal(spotCheck('Never edit `**`.'), null);
  assert.equal(spotCheck('Run `npm run codegen` after changing the schema.'), null);
  assert.deepEqual(spotCheck('Never run `npm publish`, use `make release`.'), { paths: [], command: '^npm\\s+publish\\b', instead: ['make release'] });
  assert.deepEqual(spotCheck('Never hand-edit files in `src/generated/`.').paths, ['src/generated/']);
});

test('a line removed from CLAUDE.md ends its rule; a reworded line keeps the count', () => {
  const root = testProject();
  attempt(root, edit(root, 'src/generated/categories.js'));
  const file = path.join(root, 'CLAUDE.md');
  fs.writeFileSync(file, OURS.replace('run `npm run codegen`.', 'run `npm run codegen` instead.'));
  start(root);
  const reworded = byText(root, 'instead.');
  assert.equal(reworded.breaks, 1);
  assert.equal(attempt(root, edit(root, 'src/generated/categories.js')).blocked, true);

  fs.writeFileSync(file, OURS.replace(/^- Never edit.*\n/m, ''));
  start(root);
  assert.equal(rules(root).filter((rule) => rule.text.includes('src/generated/') && rule.status === 'active').length, 0);
  assert.equal(attempt(root, edit(root, 'src/generated/categories.js')).blocked, false);
});

// --- counting and blocking ---

test('a path rule: the first edit goes through and is counted, the next is blocked, codegen never', () => {
  const root = testProject();
  const id = byText(root, 'src/generated/').id;
  const first = attempt(root, edit(root, 'src/generated/categories.js'));
  assert.equal(first.blocked, false);
  assert.equal(first.decision, 'none', 'the normal permission prompt applies');
  assert.match(first.after.hookSpecificOutput.additionalContext, new RegExp(`broke rule ${id}, in the person's words: .*${GENERATED}.*Counted 1\\. From now on it is blocked`));
  assert.match(first.after.systemMessage, /Next time it is blocked/);
  assert.equal(byText(root, 'src/generated/').breaks, 1);

  const second = attempt(root, edit(root, 'src/generated/categories.js'));
  assert.equal(second.blocked, true);
  assert.match(second.reason, new RegExp(`rule ${id}, in the person's words: "Never edit .src/generated/., run .npm run codegen.\\." \\(from CLAUDE\\.md\\)\\. ${GENERATED}`));
  assert.match(second.reason, /ask you to end it or make it a reminder only/);
  assert.match(second.reason, /Claude Code asks them to approve/);
  assert.doesNotMatch(second.reason, /(person|they) (can|should) run/);

  for (const ok of ['npm run codegen', 'cat src/generated/categories.js', 'grep travel src/generated/*.js', 'ls src/generated', 'git diff src/generated', 'npm test']) {
    assert.equal(attempt(root, bash(ok)).blocked, false, ok);
  }
  assert.equal(attempt(root, edit(root, 'src/expenses.js')).blocked, false);
  assert.equal(attempt(root, ['Read', { file_path: path.join(root, 'src/generated/categories.js') }]).blocked, false);
  assert.equal(byText(root, 'src/generated/').breaks, 1, 'none of those counted');
});

test('a blocked path cannot be written through Bash either', () => {
  const root = testProject();
  attempt(root, edit(root, 'src/generated/categories.js'));
  const routes = [
    "sed -i '' 's/a/b/' src/generated/categories.js",
    'echo "x" >> src/generated/categories.js',
    'cat > src/generated/new.js <<EOF\nexport default 1;\nEOF',
    'cp src/expenses.js src/generated/',
    'cd src && rm -rf generated',
    'rm -rf src',
    `node -e "require('fs').writeFileSync('src/generated/x.js', '')"`,
    'perl -pi -e s/a/b/ src/generated/*.js',
    `bash -c 'tee src/generated/categories.js < /dev/null'`,
    `printf x > ${path.join(root, 'src/generated/abs.js')}`,
  ];
  for (const command of routes) assert.equal(attempt(root, bash(command)).blocked, true, command);
  assert.equal(attempt(root, ['Write', { file_path: path.join(root, 'src/generated/other.js'), content: 'x' }]).blocked, true);
});

test('a copy writes only its destination: copying out of a blocked path is a read', () => {
  const root = testProject();
  attempt(root, edit(root, 'src/generated/categories.js'));
  const reads = [
    'cp src/generated/categories.js /tmp/categories.js',
    'cp -r src/generated /tmp/gen-backup',
    'rsync -a src/generated/ /tmp/gen/',
    'ln -s src/generated/categories.js cats.js',
    'rsync -t src/generated/categories.js /tmp/', // on rsync, -t keeps file times
    'scp src/generated/categories.js host:/tmp/',
  ];
  for (const command of reads) assert.equal(attempt(root, bash(command)).blocked, false, command);
  const writes = [
    'cp /tmp/categories.js src/generated/categories.js',
    'cp -t src/generated /tmp/categories.js',
    'cp src/generated/categories.js src/generated/copy.js',
    'rsync -a /tmp/gen/ src/generated/',
    'ln -sf /tmp/x src/generated/categories.js',
    'mv src/generated/categories.js /tmp/', // a move removes its source
    'rsync -t a.js src/generated/', // -t is not a target folder on rsync
    'rsync -avt a.js src/generated/',
    'cp -rt src/generated a.js b.js', // -t inside a cluster
    'cp -t src/generated -r a.js',
    'cp --target-directory=src/generated a.js',
    'ln -st src/generated ../a.js',
    'rsync --remove-source-files src/generated/categories.js /tmp/', // removes its sources, like mv
    'rsync -a --remove-source-files src/generated/ /tmp/gen/',
    'rsync a.js src/generated/ --exclude x', // an option after a file name: can't tell the destination
    'cp src/generated/categories.js', // one file name: can't tell
    'install -d src/generated/sub /tmp/x', // install -d creates every folder it names
  ];
  for (const command of writes) assert.equal(attempt(root, bash(command)).blocked, true, command);
  assert.equal(byText(root, 'src/generated/').breaks, 1, 'the reads were not counted');
});

test('a rule saved as dir/** blocks the folder itself, the same as dir/', () => {
  const root = project();
  fs.mkdirSync(path.join(root, 'src', 'generated'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'generated', 'categories.js'), 'export default [];\n');
  start(root);
  nsit(root, 'add', 'Never edit `src/generated/`.', '--deny-path', 'src/generated/**', '--instead', 'npm run codegen');
  attempt(root, edit(root, 'src/generated/categories.js'));
  for (const command of ['rm -rf src/generated', 'cp a.js src/generated/', 'cp a.js src/generated', 'mv src/generated /tmp/gen', 'cd src && rm -rf generated', 'rm -rf src']) {
    assert.equal(attempt(root, bash(command)).blocked, true, command);
  }
  for (const command of ['ls src/generated', 'cp src/generated/categories.js /tmp/', 'rm -rf src/generated-old', 'rm -rf lib/src/generated']) {
    assert.equal(attempt(root, bash(command)).blocked, false, command);
  }
  // Still tied to the project root, as in .gitignore: other/src/generated is not the same folder.
  const { matches } = require('../lib/paths.js');
  assert.equal(matches('src/generated', 'src/generated/**'), true);
  assert.equal(matches('lib/src/generated/x.js', 'src/generated/**'), false);
  assert.equal(matches('a/generated', 'generated/**'), false);
  assert.equal(matches('a/generated', 'generated/'), true);
  assert.equal(matches('src/generated', 'src/generated/**/*.js'), false);
});

test('symlinks and letter case do not get around a path rule', () => {
  const root = testProject();
  attempt(root, edit(root, 'src/generated/categories.js'));
  fs.symlinkSync(path.join(root, 'src', 'generated'), path.join(root, 'gen'));
  assert.equal(attempt(root, edit(root, 'gen/categories.js')).blocked, true);
  if (process.platform === 'darwin') assert.equal(attempt(root, edit(root, 'src/Generated/categories.js')).blocked, true);
});

test('a command rule blocks only the forbidden commands, in any position', () => {
  const root = testProject();
  const out = nsit(root, 'add', "We don't use npm install here, we use pnpm.", '--deny-command', '^npm (i|install|add)\\b', '--instead', 'pnpm install');
  assert.match(out, /first break goes through with a warning/);
  const first = attempt(root, bash('npm install --dry-run'));
  assert.equal(first.blocked, false);
  assert.match(first.after.hookSpecificOutput.additionalContext, /Counted 1/);

  for (const command of ['npm install --dry-run', 'cd app && npm i dayjs', 'FOO=1 npm add x | tail', "bash -c 'npm add x'", 'echo $(npm install)']) {
    const result = attempt(root, bash(command));
    assert.equal(result.blocked, true, command);
    assert.match(result.reason, /Forbidden: running a command that starts with `npm i`, `npm install` or `npm add`\. This rule blocks nothing else\. The right way, never blocked: `pnpm install`\./);
  }
  for (const command of ['npm test', 'npm run seed', 'npm run codegen', 'pnpm add dayjs', 'pnpm install', 'echo "npm install"', 'grep "npm install" README.md']) {
    assert.equal(attempt(root, bash(command)).blocked, false, command);
  }
});

test('--instead keeps only commands: a sentence is left out and said so, a list becomes several', () => {
  const insteadOf = (...values) => {
    const root = testProject();
    const out = nsit(root, 'add', 'Do not edit src/reports/ until Friday.', '--deny-path', 'src/reports/**', ...values.flatMap((value) => ['--instead', value]));
    return { instead: byText(root, 'src/reports/').check.instead, out };
  };
  for (const sentence of ['Leave src/reports/ unchanged until December 1st.', 'follow the .editorconfig settings', 'Ask Ana first', 'Wait until Friday']) {
    const { instead, out } = insteadOf(sentence);
    assert.deepEqual(instead, [], sentence);
    assert.match(out, /was left out: it is not a command/, sentence);
    assert.doesNotMatch(out, /The right way, never blocked/, sentence);
  }
  assert.deepEqual(insteadOf('pnpm install / pnpm add').instead, ['pnpm install', 'pnpm add']);
  assert.deepEqual(insteadOf('pnpm install or pnpm add').instead, ['pnpm install', 'pnpm add']);
  assert.deepEqual(insteadOf('Run `npm run codegen` instead.').instead, ['npm run codegen']);
  assert.deepEqual(insteadOf('run npm run codegen.').instead, ['npm run codegen']);
  for (const command of ['npm run codegen', 'pnpm', 'git add .', 'make release', 'git commit -m "keep the old format"', 'R CMD check']) {
    const { instead, out } = insteadOf(command);
    assert.deepEqual(instead, [command], command);
    assert.doesNotMatch(out, /left out/, command);
  }
});

test('update --instead with only a sentence changes nothing and asks nothing', () => {
  const root = testProject();
  nsit(root, 'add', 'Do not edit src/reports/ until Friday.', '--deny-path', 'src/reports/**', '--instead', 'make report');
  const out = nsit(root, 'update', byText(root, 'src/reports/').id, '--instead', 'Leave it alone until Friday.');
  assert.match(out, /was left out: it is not a command/);
  assert.deepEqual(byText(root, 'src/reports/').check.instead, ['make report']);
});

test('a failed command that broke a rule still counts', () => {
  const root = testProject();
  nsit(root, 'add', 'Use pnpm, not npm.', '--deny-command', '^npm (i|install|add)\\b');
  const input = { ...call(root, 'Bash', { command: 'npm install' }), hook_event_name: 'PostToolUseFailure' };
  const out = hook('post-tool-use.js', input);
  assert.equal(out.hookSpecificOutput.hookEventName, 'PostToolUseFailure');
  assert.equal(byText(root, 'pnpm').breaks, 1);
});

test('a reminder-only rule is never counted or blocked', () => {
  const root = testProject();
  for (let i = 0; i < 3; i++) assert.equal(attempt(root, edit(root, 'src/expenses.js')).blocked, false);
  assert.equal(byText(root, 'Keep functions small').breaks, 0);
  assert.match(nsit(root, 'list'), /Keep functions small\.\n.*\n\s+reminder only/);
});

test('nsit refuses checks broader than the rule', () => {
  const root = testProject();
  for (const regex of ['^npm', '\\bnpm\\b', 'npm', '.*', '^(npm|pnpm)']) {
    assert.match(nsit(root, 'add', 'Use pnpm, not npm.', '--deny-command', regex), /too broad/, regex);
  }
  assert.match(nsit(root, 'add', 'Use pnpm, not npm.', '--deny-command', '^npm (i|install|add)\\b', '--instead', 'npm install'), /too broad: it also matches `npm install`/);
  assert.match(nsit(root, 'add', 'Never touch anything.', '--deny-path', '**'), /too broad/);
  // A rule that names npm test may forbid it.
  assert.match(nsit(root, 'add', 'Never run npm test, use make test.', '--deny-command', '^npm test\\b'), /Saved/);
  assert.equal(commandProblem('^npm (i|install|add)\\b', 'Use pnpm, not npm.'), null);
});

test('a rule clearly against pnpm or yarn may block that tool; npm test and other tools stay protected', () => {
  const root = testProject();
  assert.match(nsit(root, 'add', 'Use npm, not pnpm.', '--deny-command', '^pnpm\\b'), /Saved/);
  assert.match(nsit(root, 'add', 'We use npm instead of yarn.', '--deny-command', '^yarn\\b', '--new'), /Saved/);
  for (const text of ['Use npm, not pnpm.', 'No pnpm here.', "Don't use `pnpm`, use npm.", 'Never use pnpm.', 'Avoid pnpm.']) {
    assert.equal(commandProblem('^pnpm\\b', text), null, text);
  }
  for (const text of ['We dont use yarn.', 'We don\u2019t use yarn.', 'Never run yarn.', 'Do not run yarn, use npm.', 'We DONT USE YARN.']) {
    assert.equal(commandProblem('^yarn\\b', text), null, text);
  }
  for (const text of ['We dont use pnpm.', 'Never run pnpm.']) assert.match(commandProblem('^yarn\\b', text), /yarn add dayjs/, text);
  assert.match(nsit(root, 'add', 'We don\u2019t use yarn here.', '--deny-command', '^yarn\\b', '--new'), /Saved/);
  // Not clearly against the tool: still too broad.
  for (const text of ['Use pnpm for installs.', 'Use pnpm, not npm.', 'Pin versions with pnpm.', 'Not pnpm-lock.yaml edits.']) {
    assert.match(commandProblem('^pnpm\\b', text), /pnpm add dayjs/, text);
  }
  assert.match(commandProblem('^(pnpm|yarn)\\b', 'Use npm, not pnpm.'), /yarn add dayjs/);
  // Against npm, but npm test and npm run build are not installs: still refused.
  assert.match(commandProblem('^npm\\b', 'Use pnpm, not npm.'), /npm test/);
  // A line spotted in CLAUDE.md gets no such check.
  assert.equal(spotCheck("Don't use `pnpm`, use `npm`."), null);
  // The saved check counts pnpm (first break warns, the next is blocked) and leaves npm alone.
  assert.equal(attempt(root, bash('pnpm add dayjs')).blocked, false);
  assert.equal(attempt(root, bash('pnpm install')).blocked, true);
  for (const command of ['npm install', 'npm test', 'npm run seed']) assert.equal(attempt(root, bash(command)).blocked, false, command);
});

test('a rule against new dependencies may block adding a package; a plain install is never blocked', () => {
  const root = testProject();
  // The pattern Claude wrote for "lena says no new deps, too many people install this".
  const adds = '^(npm (i|install|add)|pnpm (i|install|add)|yarn add|bun (i|install|add))( +(-[DEOPS]|--dev|--exact|--save(-dev|-exact|-optional|-peer|-prod)?))* +[^- ]';
  assert.match(nsit(root, 'add', 'No new dependencies.', '--who', 'Lena', '--why', 'too many people install this', '--deny-command', adds), /Saved/);
  for (const text of ['lena says no new deps, too many people install this', 'Don\u2019t add packages.', 'Never add a library without asking.', 'No runtime dependencies.', 'Do not add any new packages.', 'We avoid adding deps.']) {
    assert.equal(commandProblem(adds, text), null, text);
  }
  // Not clearly against new dependencies: still too broad.
  for (const text of ['Use pnpm.', 'Keep dependencies up to date.', 'Never edit package.json by hand.', 'Don\u2019t touch the packages/ folder.', 'Not every package needs a test.']) {
    assert.match(commandProblem(adds, text), /pnpm add dayjs/, text);
  }
  // A check that would also block a plain install is refused, even for this rule.
  assert.match(commandProblem('^(pnpm|yarn) (add|install)\\b', 'No new dependencies.'), /pnpm install/);
  assert.match(commandProblem('^pnpm\\b', 'No new dependencies.'), /pnpm install/);
  assert.match(commandProblem('^npm\\b', 'No new dependencies.'), /npm test/);
  // Adding a package is counted, then blocked; plain installs and everyday commands are not.
  assert.equal(attempt(root, bash('pnpm add dayjs')).blocked, false);
  assert.equal(attempt(root, bash('npm install --save-dev left-pad')).blocked, true);
  assert.equal(attempt(root, bash('yarn add lodash')).blocked, true);
  for (const command of ['npm install', 'pnpm install', 'npm i', 'npm ci', 'npm test', 'pnpm install --frozen-lockfile']) {
    assert.equal(attempt(root, bash(command)).blocked, false, command);
  }
});

// --- undoing a block: only with the person's approval ---

test('the prompt for loosening a rule is short, plain, for the person, with who, when and why', () => {
  const root = testProject();
  nsit(root, 'add', 'Use pnpm, not npm.', '--who', 'Ana', '--why', 'npm rewrites the lockfile', '--deny-command', '^npm (i|install|add)\\b', '--new');
  const rule = byText(root, 'Use pnpm, not npm.');
  const reason = pre(root, ...bash(`nsit end ${rule.id}`)).hookSpecificOutput.permissionDecisionReason;
  assert.equal(
    reason,
    `never-say-it-twice: This would end or change rule ${rule.id}, "Use pnpm, not npm." (Ana, ${rule.when}; why: npm rewrites the lockfile). ` +
      'Forbidden: running a command that starts with `npm i`, `npm install` or `npm add`. This rule blocks nothing else. Approve only if you want that.',
  );
  assert.doesNotMatch(reason, /the person|PATH|ask you again|in the person's words/);
  // Values filled in by the shell: said plainly too.
  const unclear = pre(root, ...bash(`ID=${rule.id}; nsit end "$ID"`)).hookSpecificOutput.permissionDecisionReason;
  assert.match(unclear, /^never-say-it-twice: This nsit command gets its values from the shell, so it may end or change rule .*Approve only if you want that\.$/);
  assert.doesNotMatch(unclear, /the person|PATH|ask you again/);
});

test('ending or loosening a rule with a check asks the person; other nsit calls run without asking', () => {
  const root = testProject();
  nsit(root, 'add', 'Releases happen on Tuesdays.');
  const checked = byText(root, 'src/generated/').id;
  const plain = byText(root, 'Tuesdays').id;
  for (const command of [`nsit end ${checked}`, `nsit update ${checked} --reminder-only`, `nsit update ${checked} --reset-count`, `nsit update ${checked} --deny-path 'x/'`, `nsit end ${checked} && echo ok`]) {
    const out = pre(root, ...bash(command));
    assert.equal(decision(out), 'ask', command);
    assert.match(out.hookSpecificOutput.permissionDecisionReason, /Approve only if you want that/);
  }
  for (const command of [`nsit end ${plain}`, `nsit update ${checked} --why 'it is generated'`, "nsit add 'Use dayjs.'", 'nsit list']) {
    assert.equal(decision(pre(root, ...bash(command))), 'allow', command);
  }
});

test('--reminder-only and --reset-count do what they say', () => {
  const root = testProject();
  const id = byText(root, 'src/generated/').id;
  attempt(root, edit(root, 'src/generated/categories.js'));
  assert.match(nsit(root, 'update', id, '--reset-count'), /not broken yet/);
  assert.equal(attempt(root, edit(root, 'src/generated/categories.js')).blocked, false);
  assert.match(nsit(root, 'update', id, '--reminder-only'), /reminder only/);
  for (let i = 0; i < 2; i++) assert.equal(attempt(root, edit(root, 'src/generated/categories.js')).blocked, false);
});

test('rules.json cannot be changed by hand without the person being asked', () => {
  const root = testProject();
  const store = path.join(root, STORE);
  const asks = [
    ['Edit', { file_path: store, old_string: '"breaks": 1', new_string: '"breaks": 0' }],
    ['Write', { file_path: store, content: '{"version":1,"rules":[]}' }],
    bash(`echo '{}' > ${STORE}`),
    bash(`node -e "require('fs').writeFileSync('${STORE}', '{}')"`),
    bash(`jq '.rules=[]' ${STORE} > /tmp/r.json && mv /tmp/r.json ${STORE}`),
    bash('rm -rf .claude'),
    bash(`git checkout -- ${STORE}`),
  ];
  for (const [tool, input] of asks) {
    const out = pre(root, tool, input);
    assert.equal(decision(out), 'ask', JSON.stringify(input));
    assert.match(out.hookSpecificOutput.permissionDecisionReason, /the person must approve it/);
  }
  assert.equal(decision(pre(root, ...bash(`cat ${STORE}`))), 'none');
});

test('removing or rewording the CLAUDE.md line behind a check asks the person', () => {
  const root = testProject();
  const file = path.join(root, 'CLAUDE.md');
  const line = '- Never edit `src/generated/`, run `npm run codegen`.\n';
  const removes = pre(root, 'Edit', { file_path: file, old_string: line, new_string: '' });
  assert.equal(decision(removes), 'ask');
  assert.match(removes.hookSpecificOutput.permissionDecisionReason, /removes or rewords the CLAUDE\.md line behind rule/);
  assert.equal(decision(pre(root, 'Write', { file_path: file, content: '# expense-tracker\n' })), 'ask');
  assert.equal(decision(pre(root, ...bash("sed -i '' '/generated/d' CLAUDE.md"))), 'ask');
  // Adding a line is not asked about.
  assert.equal(decision(pre(root, 'Edit', { file_path: file, old_string: '- Tests use Jest.\n', new_string: '- Tests use Jest.\n- Dates are ISO.\n' })), 'none');
});

// --- secrets written by hand ---

test('a secret written into CLAUDE.md, .claude/ or a memory folder is blocked; elsewhere it is not our call', () => {
  const root = testProject();
  const memory = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nsit-home-')), '.claude', 'projects', 'x', 'memory', 'notes.md');
  const cases = [
    ['Edit', { file_path: path.join(root, 'CLAUDE.md'), old_string: '- Tests use Jest.', new_string: `- Tests use Jest. Token: ${fake.github}` }],
    ['Write', { file_path: memory, content: `The database password is ${env.DB_PASSWORD}.` }],
    ['Write', { file_path: path.join(root, '.claude', 'notes.md'), content: `key ${env.API_KEY}` }],
    bash(`echo "deploy key ${fake.stripe}" >> CLAUDE.md`),
  ];
  for (const [tool, input] of cases) {
    const out = pre(root, tool, input);
    assert.equal(decision(out), 'deny', JSON.stringify(input).slice(0, 80));
    assert.match(out.hookSpecificOutput.permissionDecisionReason, /Write \[secret\] where the value is/);
    assert.doesNotMatch(out.hookSpecificOutput.permissionDecisionReason, new RegExp(`${fake.github}|${env.DB_PASSWORD}|${env.API_KEY}`));
  }
  assert.equal(decision(pre(root, 'Edit', { file_path: path.join(root, 'CLAUDE.md'), old_string: '- Tests use Jest.', new_string: '- Tests use Jest.\n- The token is [secret].' })), 'none');
  assert.equal(decision(pre(root, 'Write', { file_path: path.join(root, 'src', 'config.js'), content: `const port = ${env.PORT};` })), 'none');
});

// --- when something goes wrong, nothing is blocked ---

test('a broken rules.json or bad input blocks nothing and never exits with the blocking code', () => {
  const root = testProject();
  attempt(root, edit(root, 'src/generated/categories.js'));
  fs.writeFileSync(path.join(root, STORE), '{ not json');
  assert.equal(decision(pre(root, ...edit(root, 'src/generated/categories.js'))), 'none');
  assert.equal(hook('post-tool-use.js', { ...call(root, ...edit(root, 'src/generated/categories.js')), hook_event_name: 'PostToolUse' }).systemMessage.includes('could not be counted'), true);

  const garbage = hook('pre-tool-use.js', 'this is not json');
  assert.match(garbage.systemMessage, /rule check skipped/);
  assert.equal(garbage.hookSpecificOutput, undefined);
});

// --- what Claude is told ---

test('nothing says blocking does not work any more, and the brief lists the rules with a check', () => {
  const root = testProject();
  attempt(root, edit(root, 'src/generated/categories.js'));
  const text = [start(root), nsit(root, 'help'), nsit(root, 'list'), nsit(root, 'add', 'Use pnpm, not npm.', '--deny-command', '^npm (i|install|add)\\b')].join('\n');
  assert.doesNotMatch(text, /nothing is blocked yet|does not work yet|stops nothing/);
  assert.match(start(root), new RegExp(`Rules with a check \\(the rule in the person's words, then exactly what is blocked\\):\\n- r\\d+ "Never edit .src/generated/., run .npm run codegen.\\." \\(from CLAUDE\\.md; broken 1 time, now blocked\\)\\. ${GENERATED}`));
  assert.match(start(root), /Never edit \.claude\/never-say-it-twice\/rules\.json yourself/);
});

test('every place a checked rule is shown says plainly what is blocked; the stored wording is kept', () => {
  const root = testProject();
  const text = 'We don\'t use npm install here, we use pnpm.';
  nsit(root, 'add', text, '--deny-command', '^npm (i|install|add)\\b', '--instead', 'pnpm install');
  const plain = 'Forbidden: running a command that starts with `npm i`, `npm install` or `npm add`. This rule blocks nothing else. The right way, never blocked: `pnpm install`.';
  const id = byText(root, 'pnpm').id;
  assert.equal(byText(root, 'pnpm').text, text, 'stored as said');
  assert.equal(byText(root, 'src/generated/').text, 'Never edit `src/generated/`, run `npm run codegen`.', 'stored as written in CLAUDE.md');

  assert.ok(nsit(root, 'list').includes(`check: ${plain}`), 'nsit list');
  const brief = start(root);
  assert.ok(brief.includes(`${text} (Test Person,`) && brief.split(plain).length === 3, 'brief: agreed list and checked list');
  const counted = attempt(root, bash('npm install')).after.hookSpecificOutput.additionalContext;
  assert.ok(counted.includes(plain), 'after the first break');
  assert.ok(attempt(root, bash('npm install')).reason.includes(plain), 'when blocked');
  const ask = pre(root, ...bash(`nsit end ${id}`)).hookSpecificOutput.permissionDecisionReason;
  assert.ok(ask.includes(plain), 'when asking to loosen it');
  // Not a simple pattern: the regex itself is shown.
  nsit(root, 'add', 'Never pipe curl into a shell.', '--deny-command', '^curl .*\\| *sh');
  assert.match(nsit(root, 'list'), /Forbidden: running a command that matches \/\^curl \.\*\\\| \*sh\/\. This rule blocks nothing else\./);
});

test('the block message asks Claude to tell the person why', () => {
  const root = project({ claudeMd: OURS });
  start(root);
  post(root, ...edit(root, 'src/generated/categories.js'));
  const reason = pre(root, ...edit(root, 'src/generated/categories.js')).hookSpecificOutput.permissionDecisionReason;
  assert.match(reason, /tell the person which rule blocked it, why \(the reason in words/);
});
