// Break detection: does a tool call do what a rule forbids? Pure: nothing here writes anything.
// A rule's check is { paths: [globs that must not be written], command: '<regex>', instead: [...] }.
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

// Why a command pattern is too broad for its rule, or null if it is fine.
function commandProblem(source, text = '', instead = []) {
  const regex = commandRegex(source);
  if (!regex) return 'it is not a valid regular expression';
  if (runs(regex, '') || runs(regex, 'x') || runs(regex, 'ls -la')) return 'it matches almost every command';
  const said = String(text).toLowerCase();
  for (const command of instead) if (runs(regex, command)) return `it also matches \`${command}\`, the command to run instead`;
  for (const command of EVERYDAY) if (runs(regex, command) && !said.includes(command)) return `it would also block \`${command}\``;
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
const GIT_READ = new Set('diff log show status blame grep ls-files ls-tree rev-parse describe shortlog reflog add commit fetch push remote config branch tag'.split(' '));
const DESTRUCTIVE = new Set('rm rmdir unlink mv cp rsync git find chmod chown sed perl prettier eslint biome tar unzip ln trash shred'.split(' '));
const WRITES = new Set(['>', '>>', '>|', '&>', '&>>', '<>']);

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

// The simple commands of a Bash command, each with what it may write.
function analyseBash(command, cwd, root) {
  let here = cwd;
  const result = [];
  for (const simple of commands(command)) {
    const [name, ...args] = simple.words;
    const base = path.basename(name || '');
    const entry = {
      text: commandText(simple),
      name: base,
      readOnly: simple.words.length ? isReadOnly(simple.words) : true,
      destructive: DESTRUCTIVE.has(base),
      writes: simple.redirects.filter((r) => WRITES.has(r.op)).flatMap((r) => candidates([r.target], here, root)),
      args: base === 'nsit' ? [] : candidates(args, here, root, DESTRUCTIVE.has(base)),
    };
    if (entry.destructive && !entry.readOnly && base === 'git') {
      entry.destructive = /\b(checkout|restore|clean|reset|rm|mv|stash|switch)\b/.test(args.join(' '));
    }
    result.push(entry);
    if (base === 'cd') here = path.resolve(here, (args[0] || os.homedir()).replace(/^~(?=\/|$)/, os.homedir()));
  }
  return result;
}

// Does this simple command write to, or remove, what the pattern names?
function touches(entry, pattern) {
  if (entry.writes.some((rel) => matches(rel, pattern))) return true;
  if (entry.readOnly || entry.name === 'nsit') return false;
  if (entry.args.some((rel) => matches(rel, pattern))) return true;
  return entry.destructive && entry.args.some((rel) => holds(rel, pattern));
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

// The active rules this action breaks.
function breaksIn(rules, action) {
  const broken = [];
  for (const rule of rules) {
    if (rule.status !== 'active' || !rule.check) continue;
    const { paths, command, instead } = rule.check;
    const regex = command ? commandRegex(command) : null;
    const allowed = (entry) => entry.name === 'nsit' || instead.some((cmd) => squash(entry.text).startsWith(squash(cmd)));
    const hit =
      action.files.some((rel) => paths.some((glob) => matches(rel, glob))) ||
      action.bash.some(
        (entry) => !allowed(entry) && ((regex && runs(regex, entry.text)) || paths.some((glob) => touches(entry, glob))),
      );
    if (hit) broken.push(rule);
  }
  return broken;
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
function checkSummary(check) {
  if (!check) return '';
  const forbidden = [];
  if (check.paths.length) forbidden.push(`writing to ${either(check.paths.map(tick))}`);
  if (check.command) {
    const listed = commandsOf(check.command);
    forbidden.push(listed ? `running a command that starts with ${either(listed.map(tick))}` : `running a command that matches /${check.command}/`);
  }
  let text = `Forbidden: ${forbidden.join(', and ')}. This rule blocks nothing else.`;
  if (check.instead.length) text += ` The right way, never blocked: ${either(check.instead.map(tick))}.`;
  return text;
}

module.exports = { checkSummary, commandsOf, EVERYDAY, commandProblem, pathProblem, commandRegex, analyseBash, touches, actionOf, breaksIn, WRITE_TOOLS };
