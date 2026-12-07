// Break detection: does a tool call do what a rule forbids? Pure: nothing here writes anything.
// A rule's check is { paths: [globs that must not be written], command: '<regex>', instead: [...] }.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { commands, commandText } = require('./shell.js');
const { normalize, matches, holds, relative, expand } = require('./paths.js');

// Commands a check must leave alone unless the rule names them.
const EVERYDAY = [
  'npm test', 'npm run test', 'npm run build', 'npm run dev', 'npm run lint', 'npm run seed', 'npm start',
  'node --test', 'pnpm add dayjs', 'pnpm install', 'yarn add dayjs', 'git status', 'git diff', 'git log',
  'git add .', 'ls', 'cat package.json', 'echo done', 'make', 'python -m pytest',
];

function commandRegex(source) {
  try {
    return new RegExp(source, 'y'); // sticky: it must match from the start of a command
  } catch {
    return null;
  }
}

const runs = (regex, text) => {
  regex.lastIndex = 0;
  return regex.test(text);
};

// Does the rule clearly speak against this tool ("Use npm, not pnpm.", "No yarn.", "instead of yarn",
// "we dont use yarn", "never run yarn")? A curly apostrophe counts as a straight one.
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function against(tool, said) {
  const text = said.replace(/[\u2018\u2019\u02bc]/g, "'");
  return new RegExp(`(^|[^\\w-])(not|no|never|avoid|without|instead of|stop using|(do not|don't|dont|never) (use|run))\\s+\`?${escapeRegex(tool)}\`?(?![\\w-])`).test(text);
}

// Is the rule clearly against adding dependencies ("no new deps", "don't add packages", "no runtime
// dependencies")? package.json and a packages/ folder are not dependencies.
const DEP = '(?:deps?|dependenc(?:y|ies)|packages?|librar(?:y|ies)|libs?)(?![\\w/-]|\\.\\w)';
const NEG = "(?:no|not|never|avoid|without|stop|don't|dont|do not|zero)";
const ADDING = '(?:add|adding|install|installing|introduce|introducing|pull in|new|more|extra|additional|any)';
const NO_NEW_DEPS = [
  new RegExp(`(^|[^\\w-])${NEG}\\s+(?:[\\w-]+\\s+){0,3}?${ADDING}\\s+(?:[\\w-]+\\s+){0,2}?${DEP}`),
  new RegExp(`(^|[^\\w-])(?:no|zero)\\s+(?:[\\w-]+\\s+)?${DEP}`),
];
function againstNewDeps(said) {
  const text = said.replace(/[\u2018\u2019\u02bc]/g, "'");
  return NO_NEW_DEPS.some((regex) => regex.test(text));
}

// An everyday command the rule may still forbid: installing packages with a tool the rule is against,
// or adding a named package when the rule is against new dependencies.
// Other everyday commands (`npm test`, a plain `pnpm install`) stay protected.
function excused(command, said) {
  const [tool, verb, name] = command.split(' ');
  if (!/^(add|install|i)$/.test(verb || '')) return false;
  return against(tool, said) || (Boolean(name) && againstNewDeps(said));
}

// Why a command pattern is too broad for its rule, or null if it is fine.
// With strict, no everyday command is excused (checks spotted in CLAUDE.md lines).
function commandProblem(source, text = '', instead = [], { strict = false } = {}) {
  const regex = commandRegex(source);
  if (!regex) return 'it is not a valid regular expression';
  if (runs(regex, '') || runs(regex, 'x') || runs(regex, 'ls -la')) return 'it matches almost every command';
  const said = String(text).toLowerCase();
  for (const command of instead) if (runs(regex, command)) return `it also matches \`${command}\`, the command to run instead`;
  for (const command of EVERYDAY) {
    if (runs(regex, command) && !said.includes(command) && (strict || !excused(command, said))) return `it would also block \`${command}\``;
  }
  return null;
}

// Why a path pattern is too broad, or null if it is fine.
function pathProblem(glob) {
  const plain = normalize(glob).replace(/\/+$/, '');
  if (!plain || plain === '.' || /^(\*+\/?)+$/.test(plain) || /^\*\*\/\*$/.test(plain)) return 'it matches every file';
  if (plain.startsWith('..')) return 'it is outside the project';
  return null;
}

// --- what a Bash command reads and writes ---

const READ_ONLY = new Set(
  ('cat less more head tail grep egrep fgrep rg ag ack ls ll la wc diff cmp file stat tree echo printf pwd which ' +
    'type realpath readlink basename dirname du df jq yq bat nl od hexdump xxd md5 md5sum shasum sha1sum sha256sum ' +
    'cut uniq column test [ true false cd pushd popd sleep date whoami env printenv history man help')
    .split(' '),
);
const GIT_READ = new Set(
  ('diff log show status blame grep ls-files ls-tree rev-parse describe shortlog reflog add commit fetch push remote config branch tag ' +
    'check-ignore check-attr cat-file rev-list show-ref for-each-ref ls-remote merge-base name-rev count-objects var version help')
    .split(' '),
);
const DESTRUCTIVE = new Set('rm rmdir unlink mv cp rsync git find chmod chown sed perl prettier eslint biome tar unzip ln trash shred'.split(' '));
const WRITES = new Set(['>', '>>', '>|', '&>', '&>>', '<>']);
// Commands that only read their sources and write their destination, the last file named:
// `cp src/generated/x /tmp/x` reads the protected file and writes nothing there.
const COPIES = new Set(['cp', 'rsync', 'ln', 'scp']);
// Options that name the destination folder (cp -t, ln -t, also inside a cluster such as -rt).
// On rsync and scp, -t means something else.
const TARGET_OPTION = /^(-[A-Za-z]*t|--target-directory)/;
// Options that remove the sources: then the sources are written too, as with mv.
const REMOVES_SOURCES = /^--remove-(source|sent)-files$/;

// The destination of a copy, or null when it can't be told for sure: then every path the
// command names counts as written, as for any other command.
function destinationOf(base, args) {
  const operands = [];
  let ended = false;
  for (const arg of args) {
    if (!ended && arg === '--') {
      ended = true;
      continue;
    }
    if (!ended && arg.startsWith('-') && arg !== '-') {
      if (operands.length) return null; // an option after a file name may take that name as its value
      if ((base === 'cp' || base === 'ln') && TARGET_OPTION.test(arg)) return null;
      if (base === 'rsync' && REMOVES_SOURCES.test(arg.split('=')[0])) return null;
      continue;
    }
    operands.push(arg);
  }
  return operands.length >= 2 ? operands.slice(-1) : null;
}

function isReadOnly(words) {
  const [name, ...args] = words;
  const base = path.basename(name || '');
  if (base === 'git') {
    const sub = args.find((arg, i) => !arg.startsWith('-') && !['-C', '-c'].includes(args[i - 1]));
    return GIT_READ.has(sub) && !args.includes('-o');
  }
  if (base === 'find') return !args.some((arg) => /^-(delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/.test(arg));
  if (base === 'sed' || base === 'perl') return !args.some((arg) => /^-[a-zA-Z]*i/.test(arg) || arg.startsWith('--in-place'));
  if (base === 'sort') return !args.some((arg) => /^-o|^--output/.test(arg));
  return READ_ONLY.has(base);
}

// Every path-looking piece of the words, as paths inside the project ('.' is the project itself).
// A bare word such as `test` counts only for commands that remove or move files: in `npm test`
// it is a script name, not a folder.
function candidates(words, cwd, root, bareWords = true) {
  const found = new Set();
  let pieces = 0;
  for (const word of words) {
    for (const piece of new Set([word, ...word.split(/[\s'"`=,;:()[\]{}<>]+/)])) {
      if (!piece || /^-/.test(piece) || /^[a-z][a-z0-9+.-]*:\/\//i.test(piece) || piece.length > 300) continue;
      if (!bareWords && !/[/.*?[]/.test(piece)) continue;
      if (++pieces > 300) return [...found];
      for (const file of expand(piece, cwd)) {
        const rel = relative(root, file, cwd);
        if (rel) found.add(rel);
      }
    }
  }
  return [...found];
}

// A folder as written in a command, or null when it can't be known without running it.
function folderOf(target, from) {
  if (target === undefined || target === '-' || /[$`*?[]/.test(target) || /^~[^/]/.test(target)) return null;
  const expanded = target.replace(/^~(?=\/|$)/, os.homedir());
  if (path.isAbsolute(expanded)) return expanded;
  return from === null ? null : path.resolve(from, expanded);
}

// Flags that make a command act in another folder.
const FOLDER_FLAGS = /^(-C|--prefix|--dir|--cwd|--directory)(?:=(.*))?$/;
const WORKSPACE_FLAGS = /^(-w|--workspace|--filter)(?:=(.*))?$/;
const PACKAGE_TOOLS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const DASH_C_TOOLS = new Set(['git', 'make', 'tar', 'npm', 'pnpm']); // elsewhere -C means other things

// Where one command runs: a folder, or null if that can't be told.
function runsIn(base, args, from) {
  for (let i = 0; i < args.length; i++) {
    const folder = FOLDER_FLAGS.exec(args[i]);
    if (folder && (folder[1] !== '-C' || DASH_C_TOOLS.has(base))) return folderOf(folder[2] ?? args[i + 1], from);
    const workspace = PACKAGE_TOOLS.has(base) && WORKSPACE_FLAGS.exec(args[i]);
    if (workspace) {
      // A workspace is named by its folder or by its package name. Only a folder can be placed.
      const named = folderOf(workspace[2] ?? args[i + 1], from);
      return named && fs.existsSync(named) ? named : null;
    }
  }
  return from;
}

// The simple commands of a Bash command, each with what it may write and where it runs.
function analyseBash(command, cwd, root) {
  let here = cwd; // used to read the paths in a command
  let known = cwd; // the same, or null once a `cd` can't be followed
  const outer = [];
  const result = [];
  for (const simple of commands(command)) {
    if (simple.enter) outer.push([here, known]);
    if (simple.leave) [here, known] = outer.pop() || [here, known];
    if (simple.enter || simple.leave) continue;
    const [name, ...args] = simple.words;
    const base = path.basename(name || '');
    const entry = {
      text: commandText(simple),
      words: simple.words,
      cwd: known ?? cwd,
      folder: runsIn(base, args, known),
      name: base,
      readOnly: simple.words.length ? isReadOnly(simple.words) : true,
      destructive: DESTRUCTIVE.has(base),
      writes: simple.redirects.filter((r) => WRITES.has(r.op)).flatMap((r) => candidates([r.target], here, root)),
      args: base === 'nsit' ? [] : candidates(args, here, root, DESTRUCTIVE.has(base)),
    };
    // What the command may write: every path it names, or for a copy only its destination.
    const destination = COPIES.has(base) ? destinationOf(base, args) : null;
    entry.targets = destination ? candidates(destination, here, root, true) : entry.args;
    if (entry.destructive && !entry.readOnly && base === 'git') {
      entry.destructive = /\b(checkout|restore|clean|reset|rm|mv|stash|switch)\b/.test(args.join(' '));
    }
    result.push(entry);
    if (base === 'cd' || base === 'pushd' || base === 'popd') {
      const target = args.find((arg) => arg === '-' || !arg.startsWith('-'));
      if (base === 'popd') known = null;
      else {
        known = folderOf(target === undefined && base === 'cd' ? os.homedir() : target, known);
        here = known ?? path.resolve(here, target || '.');
      }
    }
  }
  return result;
}

// Does this simple command write to, or remove, what the pattern names?
function touches(entry, pattern) {
  if (entry.writes.some((rel) => matches(rel, pattern))) return true;
  if (entry.readOnly || entry.name === 'nsit') return false;
  if (entry.targets.some((rel) => matches(rel, pattern))) return true;
  return entry.destructive && entry.targets.some((rel) => holds(rel, pattern));
}

const WRITE_TOOLS = { Edit: 'file_path', Write: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };

// What a tool call does, in the terms rules are written in: files written and Bash commands run.
function actionOf(input, root) {
  const cwd = input.cwd || root;
  const field = WRITE_TOOLS[input.tool_name];
  if (field) {
    const file = input.tool_input?.[field];
    const rel = relative(root, file, cwd);
    return { files: rel ? [rel] : [], bash: [] };
  }
  if (input.tool_name === 'Bash' && typeof input.tool_input?.command === 'string') {
    return { files: [], bash: analyseBash(input.tool_input.command, cwd, root) };
  }
  return { files: [], bash: [] };
}

const squash = (text) => text.trim().replace(/\s+/g, ' ');

// Is the folder inside what the pattern names?
const folderMatches = (rel, pattern) => (rel === '.' ? matches('_', pattern) : matches(rel, pattern) || matches(`${rel}/_`, pattern));

// Is this command inside a rule's path scope: 'in', 'out' or 'unknown'? It is inside if it names
// a path there or runs there. It is unknown if it names none and its folder can't be told.
function scopeOf(entry, patterns, root) {
  const named = [...entry.args, ...entry.writes];
  if (named.some((rel) => patterns.some((glob) => matches(rel, glob)))) return 'in';
  if (entry.folder === null) return 'unknown';
  const rel = relative(root, entry.folder);
  return rel && patterns.some((glob) => folderMatches(rel, glob)) ? 'in' : 'out';
}

// The active rules this action breaks (`broken`), and those it may break (`unsure`): a command
// rule limited to a path, run in a folder that can't be told. A rule with no path scope, keywords
// or not, applies everywhere.
function judge(rules, action, root) {
  const broken = [];
  const unsure = [];
  for (const rule of rules) {
    if (rule.status !== 'active' || !rule.check) continue;
    const { paths, command, instead } = rule.check;
    const regex = command ? commandRegex(command) : null;
    const scope = rule.where.paths;
    const allowed = (entry) => entry.name === 'nsit' || instead.some((cmd) => squash(entry.text).startsWith(squash(cmd)));
    const candidates = action.bash.filter((entry) => !allowed(entry));
    const forbidden = regex ? candidates.filter((entry) => runs(regex, entry.text)) : [];
    const where = forbidden.map((entry) => (scope.length ? scopeOf(entry, scope, root) : 'in'));
    const hit =
      action.files.some((rel) => paths.some((glob) => matches(rel, glob))) ||
      candidates.some((entry) => paths.some((glob) => touches(entry, glob))) ||
      where.includes('in');
    if (hit) broken.push(rule);
    else if (where.includes('unknown')) unsure.push(rule);
  }
  return { broken, unsure };
}

// --- a check in plain words ---

// A simple pattern such as ^npm (i|install|add)\b as the commands it stands for, or null.
function commandsOf(source) {
  const body = String(source)
    .replace(/^(?:\^|\\b)+/, '')
    .replace(/(?:\\b|\(\?:\\s\|\$\)|\$)$/, '')
    .replace(/\\s[+*]?/g, ' ')
    .replace(/\\([.\-/])/g, '$1');
  // Plain text, at most one (a|b|c) group, more plain text.
  const match = /^([^()|[\]*+?{}^$\\]*)(?:\((?:\?:)?([^()[\]*+?{}^$\\]*)\)([^()|[\]*+?{}^$\\]*))?$/.exec(body);
  if (!match) return null;
  const options = match[2] !== undefined ? match[2].split('|') : [''];
  const found = options.map((option) => `${match[1]}${option}${match[3] || ''}`.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return found.length ? found : null;
}

const tick = (text) => `\`${text}\``;
const either = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items.at(-1)}`);

// What a check forbids and what the right way is, in plain words. The rule's own text is kept
// as the person wrote it; this goes next to it, so a line like "Never edit X, run Y" is not
// read as forbidding Y.
function checkSummary(check, scope = []) {
  if (!check) return '';
  const forbidden = [];
  if (check.paths.length) forbidden.push(`writing to ${either(check.paths.map(tick))}`);
  if (check.command) {
    const listed = commandsOf(check.command);
    const what = listed ? `running a command that starts with ${either(listed.map(tick))}` : `running a command that matches /${check.command}/`;
    forbidden.push(scope.length ? `${what}, in ${either(scope.map(tick))} or on a path there` : what);
  }
  let text = `Forbidden: ${forbidden.join(', and ')}. This rule blocks nothing else.`;
  if (check.instead.length) text += ` The right way, never blocked: ${either(check.instead.map(tick))}.`;
  return text;
}

module.exports = { checkSummary, commandsOf, EVERYDAY, commandProblem, pathProblem, commandRegex, analyseBash, touches, actionOf, judge, WRITE_TOOLS };
