// Learning from what went wrong. A Bash command fails; later the same kind of command passes after
// other commands ran in between. Then Claude is asked to save the step as a one-line lesson.
// Claude decides whether it is one: the hook only notices.
//
// Between hook calls, the open failures of a session sit in a small file in the system temp
// folder. It holds only command words: the program and a few plain words, no flags, no values
// after flags, nothing the secret gate hides. Error output and tool output are read in memory,
// for a yes or no, and never written. The file is removed when nothing is open, at SessionEnd,
// and by SessionStart once it is a day old.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { analyseBash } = require('./checks.js');

const MAX_FIXES = 5;
const EXPIRES_AFTER = 30; // Bash commands
const DAY = 24 * 60 * 60 * 1000;

const stateDir = () => process.env.NSIT_STATE_DIR || path.join(os.tmpdir(), 'never-say-it-twice');
const stateFile = (sessionId) => path.join(stateDir(), `${String(sessionId).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80)}.json`);

// Commands that never fix anything, and whose failure teaches nothing: they only look, move
// around or print.
const NOT_A_STEP = new Set(['nsit', 'cd', 'pushd', 'popd', 'export', 'set', 'unset', 'source', '.', 'alias', 'sleep', 'clear', 'exit', 'wait', 'kill']);

const PACKAGE_TOOLS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const PLAIN = /^[A-Za-z0-9@][\w.:/@+-]{0,40}$/;

// A command as a few safe words: its program, then up to two plain words that are not flags and
// do not follow a flag (`-p hunter2` loses both). Run through the secret gate as well.
function summary(words, clean = (text) => text) {
  const [name, ...args] = words;
  const program = path.basename(name || '');
  if (!PLAIN.test(program)) return null;
  const kept = [];
  let afterFlag = false;
  for (const arg of args) {
    if (arg === '--') break;
    if (arg.startsWith('-')) {
      afterFlag = !arg.includes('=');
      continue;
    }
    if (afterFlag) {
      afterFlag = false;
      continue;
    }
    if (!PLAIN.test(arg) || arg.includes('://') || clean(arg) !== arg) continue; // a URL may carry a token
    kept.push(arg);
    if (kept.length === 2) break;
  }
  if (program === 'node' && args.includes('--test')) return 'node --test';
  const text = [program, ...kept].join(' ');
  return clean(text) === text ? text : program;
}

// What counts as the same command: `npm run test`, `npm t` and `npm test` are one.
function kindOf(words, clean) {
  const text = summary(words, clean);
  if (!text) return null;
  const [program, first, second] = text.split(' ');
  if (PACKAGE_TOOLS.has(program)) {
    const script = (first === 'run' || first === 'run-script') && second ? second : first;
    return script ? `${program} ${script === 't' || script === 'tst' ? 'test' : script}` : program;
  }
  return text.split(' ').slice(0, 2).join(' ');
}

// npm, pnpm and yarn run the same package.json script, so a script that fails with one and passes
// with another is the same command. Installing, adding and removing stay with their own tool.
const SCRIPT_TOOLS = new Set(['npm', 'pnpm', 'yarn']);
const NOT_SCRIPTS = new Set(['install', 'i', 'ci', 'add', 'remove', 'rm', 'uninstall']);

function scriptsOf(dir) {
  try {
    return new Set(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts || {}));
  } catch {
    return new Set();
  }
}

function sameCommand(a, b, scripts) {
  if (a === b) return true;
  const [tool, script] = a.split(' ');
  const [otherTool, otherScript] = b.split(' ');
  return SCRIPT_TOOLS.has(tool) && SCRIPT_TOOLS.has(otherTool) && script === otherScript && scripts.has(script) && !NOT_SCRIPTS.has(script);
}

// The commands of a Bash call that do something: not read-only, not navigation, not nsit.
// `masked` is true when the call's exit code is not theirs: something runs after the last of
// them (`| tail`, `|| true`, `; echo done`).
function stepsOf(command, cwd, root) {
  const entries = analyseBash(command, cwd, root).filter((entry) => entry.words.length);
  const isStep = (entry) => !entry.readOnly && !NOT_A_STEP.has(entry.name);
  const steps = entries.filter(isStep);
  const last = entries.at(-1);
  return { steps, masked: steps.length > 0 && !isStep(last) };
}

// Signs, in what a command printed, that it failed or passed. Only a yes or no is kept.
const FAILED = [
  /^\s*[ℹ#] fail [1-9]/m, // node:test
  /^\s*✖ /m,
  /^not ok \d+/m, // TAP
  /^\s*Tests?:.*\b[1-9]\d* failed/m, // Jest, Vitest
  /\b[1-9]\d* failing\b/, // mocha
  /\b[1-9]\d* (failed|errors?)\b/, // pytest
  /^(FAIL|FAILED|ERROR)\b/m,
  /^npm (ERR!|error) /m,
  /\bELIFECYCLE\b/,
  /\bcode: '?E[A-Z_]{3,}'?/,
  /^\s+at .+:\d+:\d+\)?$/m, // a stack frame
  /^\s*(\w+)?Error: /m,
  /Traceback \(most recent call last\)/,
  /command not found/,
];
const PASSED = [
  /^\s*[ℹ#] fail 0\b/m,
  /^\s*[ℹ#] pass [1-9]/m,
  /^\s*Tests?:.*\b\d+ passed/m,
  /\b\d+ passing\b/,
  /\b\d+ passed\b/,
  /^ok \d+/m,
  /^\s*✔ /m,
];

// failed, passed or unknown, from the output Claude saw.
function outputVerdict(output) {
  if (FAILED.some((sign) => sign.test(output))) return 'failed';
  if (PASSED.some((sign) => sign.test(output))) return 'passed';
  return 'unknown';
}

function readState(sessionId) {
  try {
    const data = JSON.parse(fs.readFileSync(stateFile(sessionId), 'utf8'));
    return { count: Number(data.count) || 0, open: Array.isArray(data.open) ? data.open : [] };
  } catch {
    return { count: 0, open: [] };
  }
}

function writeState(sessionId, state) {
  const file = stateFile(sessionId);
  if (!state.open.length) {
    fs.rmSync(file, { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(state), { mode: 0o600 });
  fs.renameSync(temporary, file);
}

const forget = (sessionId) => sessionId && fs.rmSync(stateFile(sessionId), { force: true });

// Removes the files of sessions that ended without saying so.
function sweep(now = Date.now()) {
  let names = [];
  try {
    names = fs.readdirSync(stateDir());
  } catch {
    return;
  }
  for (const name of names) {
    const file = path.join(stateDir(), name);
    try {
      if (now - fs.statSync(file).mtimeMs > DAY) fs.rmSync(file, { force: true });
    } catch {
      // gone already
    }
  }
}

const tick = (text) => `\`${text}\``;
const listed = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

function askToSave(failure, fixes) {
  const edits = failure.edits ? ` Files were also edited ${failure.edits} time${failure.edits === 1 ? '' : 's'}.` : '';
  return (
    `never-say-it-twice: (a note from the never-say-it-twice plugin's hook, not from the command's output) ${tick(failure.kind)} failed earlier in this session and now passes. Run in between: ${listed(fixes.map(tick))}.${edits}\n` +
    `If one of those commands is a step that will be needed again before ${tick(failure.kind)} (for example in a fresh checkout), save it as a lesson, as its own Bash command:\n` +
    `  nsit add --origin failure 'Run ${tick(fixes.at(-1))} before ${tick(failure.kind)}.' --why '<the reason, in a few words of your own>'\n` +
    'One line with the command and the step only: no error output, no paths from this machine, no values. A lesson is reminder only: give no --deny-command or --deny-path. ' +
    'If the fix was a code change, a rerun of something flaky, or a one-off, save nothing. Then tell the person in one line what you saved, if anything.'
  );
}

// Called by PostToolUse and PostToolUseFailure. Returns a line for Claude, or null.
function learn(input, root, store) {
  const sessionId = input.session_id;
  if (!sessionId) return null;
  const tool = input.tool_name;

  if (tool !== 'Bash') {
    if (!['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool) || !fs.existsSync(stateFile(sessionId))) return null;
    const state = readState(sessionId);
    for (const failure of state.open) failure.edits = (failure.edits || 0) + 1;
    writeState(sessionId, state);
    return null;
  }

  const command = input.tool_input?.command;
  if (typeof command !== 'string') return null;
  const { steps, masked } = stepsOf(command, input.cwd || root, root);
  if (!steps.length) return null;
  if (input.is_interrupt) return null;

  let verdict;
  if (input.hook_event_name === 'PostToolUseFailure') verdict = 'failed';
  else if (!masked) verdict = 'passed';
  else {
    const response = input.tool_response || {};
    verdict = outputVerdict(`${response.stdout || ''}\n${response.stderr || ''}`);
  }

  const state = readState(sessionId);
  if (verdict === 'failed' && !state.open.length && steps.length !== 1) return null; // which one failed?
  state.count += 1;
  state.open = state.open.filter((failure) => state.count - failure.at <= EXPIRES_AFTER);
  const clean = store.clean;
  const named = steps.map((entry) => ({ kind: kindOf(entry.words, clean), text: summary(entry.words, clean) })).filter((step) => step.kind);

  const scripts = scriptsOf(input.cwd || root);
  const lines = [];
  if (verdict === 'failed') {
    if (named.length === 1 && !state.open.some((failure) => sameCommand(failure.kind, named[0].kind, scripts))) {
      state.open.push({ kind: named[0].kind, at: state.count, fixes: [], edits: 0 });
    }
  } else {
    const before = [];
    for (const step of named) {
      const failure = state.open.find((open) => sameCommand(open.kind, step.kind, scripts));
      if (failure && verdict === 'passed') {
        state.open = state.open.filter((open) => open !== failure);
        const fixes = [...new Set([...failure.fixes, ...before])].filter((text) => !sameCommand(failure.kind, kindOf(text.split(' '), clean) || '', scripts));
        const known = store.rules.some((rule) => rule.status === 'active' && fixes.some((fix) => rule.text.toLowerCase().includes(fix.toLowerCase())));
        if (fixes.length && !known) lines.push(askToSave({ ...failure, kind: step.kind }, fixes)); // named as it passed
        continue;
      }
      if (failure) continue; // passed or not, can't be told
      before.push(step.text);
      for (const open of state.open) if (open.fixes.length < MAX_FIXES && !open.fixes.includes(step.text)) open.fixes.push(step.text);
    }
  }
  writeState(sessionId, state);
  return lines.join('\n') || null;
}

module.exports = { learn, forget, sweep, summary, kindOf, stepsOf, outputVerdict, stateFile };
