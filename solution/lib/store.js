// The rule store: .claude/never-say-it-twice/rules.json in the project, meant to be committed.
// Nothing is written or returned without passing the secret gate.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { MARK, createGate } = require('./secrets.js');

const STORE = path.join('.claude', 'never-say-it-twice', 'rules.json');
const ORIGINS = ['said', 'failure', 'claude-md'];
const STATUSES = ['active', 'ended'];
const UNTIL_TYPES = ['branch-merged', 'file-exists', 'file-gone', 'date'];

// The nearest folder upwards that has a store or a git repository, else the folder itself.
function findRoot(from) {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, STORE)) || fs.existsSync(path.join(dir, '.git'))) return dir;
    if (path.dirname(dir) === dir) return path.resolve(from);
  }
}

function today() {
  const now = new Date();
  const two = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

function gitUser(root) {
  try {
    const name = execFileSync('git', ['config', 'user.name'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return name.trim() || 'the user';
  } catch {
    return 'the user';
  }
}

// Keeps only the known fields, each one cleaned. Free text keeps a [secret] mark; a path,
// pattern or command with a secret in it is useless, so it is dropped.
function cleanRule(rule, clean) {
  const sentence = (value) => (typeof value === 'string' ? clean(value.trim()) : '');
  const exact = (value) => (typeof value === 'string' && value.trim() && clean(value) === value ? value.trim() : null);
  const list = (values) => [...new Set((Array.isArray(values) ? values : []).map(exact).filter(Boolean))];

  const check = rule.check && {
    paths: list(rule.check.paths),
    command: exact(rule.check.command),
    instead: list(rule.check.instead),
  };
  const until = rule.until && UNTIL_TYPES.includes(rule.until.type) && exact(rule.until.value);
  const result = {
    id: /^r\d+$/.test(rule.id) ? rule.id : null,
    text: sentence(rule.text),
    why: sentence(rule.why),
    who: sentence(rule.who),
    when: /^\d{4}-\d{2}-\d{2}$/.test(rule.when) ? rule.when : today(),
    origin: ORIGINS.includes(rule.origin) ? rule.origin : 'said',
    where: { paths: list(rule.where?.paths), keywords: list(rule.where?.keywords) },
    // A lesson learned from a failure is reminder only, however the file came to say otherwise.
    check: check && (check.paths.length || check.command) && rule.origin !== 'failure' ? check : null,
    until: until ? { type: rule.until.type, value: until } : null,
    refs: list(rule.refs),
    breaks: Number.isInteger(rule.breaks) && rule.breaks > 0 ? rule.breaks : 0,
    status: STATUSES.includes(rule.status) ? rule.status : 'active',
  };
  if (rule.ended) {
    const when = /^\d{4}-\d{2}-\d{2}$/.test(rule.ended.when) ? rule.ended.when : today();
    result.ended = { when, reason: sentence(rule.ended.reason) };
  }
  // Where the end condition stood when the rule got it, and the branch commit seen last.
  const seen = rule.untilSeen;
  if (result.until && seen && ['met', 'waiting'].includes(seen.state)) {
    result.untilSeen = { state: seen.state };
    if (/^[0-9a-f]{40}$/.test(seen.tip)) result.untilSeen.tip = seen.tip;
  }
  // Missing paths the person chose to keep: not raised again.
  if (list(rule.kept).length) result.kept = list(rule.kept);
  const hash = (value) => /^[0-9a-f]{8,64}$/.test(value);
  if (hash(rule.line)) result.line = rule.line;
  // A CLAUDE.md line this rule is to replace: its hash and words, and the hash of the new line.
  if (rule.replaces && hash(rule.replaces.line) && hash(rule.replaces.wanted)) {
    result.replaces = { line: rule.replaces.line, wanted: rule.replaces.wanted, text: sentence(rule.replaces.text) };
  }
  return result;
}

// Every string anywhere inside a value.
function strings(value) {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
}

// Is there anything to remember besides the hidden value?
function saysSomething(text) {
  const rest = text.split(MARK).join(' ').toLowerCase();
  const filler = /^(remember|also|and|the|a|an|is|it|this|that|too|note|please|use|uses|we|our|of|to|for|s)$/;
  return (rest.match(/[a-z]+/g) || []).some((word) => !filler.test(word));
}

function nextId(rules) {
  return `r${1 + Math.max(0, ...rules.map((rule) => Number(rule.id?.slice(1)) || 0))}`;
}

// Opens the store of the project that `from` is in. With dryRun, save() changes nothing on disk.
function openStore(from, { dryRun = false } = {}) {
  const root = findRoot(from);
  const file = path.join(root, STORE);
  const clean = createGate(root);
  let rules = [];
  let hidden = false;

  if (fs.existsSync(file)) {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      // The parser's own message quotes the file, so it is not passed on.
      throw new Error(`${STORE} is not valid JSON. It was left as it is: fix it by hand.`);
    }
    if (!Array.isArray(data?.rules)) throw new Error(`${STORE} has no list of rules. It was left as it is.`);
    for (const raw of data.rules.filter((rule) => rule && typeof rule === 'object')) {
      const rule = cleanRule(raw, clean);
      const { line, ...written } = raw; // the line hash is checked by its shape
      if (strings(written).some((value) => clean(value) !== value)) hidden = true;
      if (!rule.id) rule.id = nextId(rules);
      if (rule.text) rules.push(rule);
    }
  }

  function save() {
    rules = rules.map((rule) => cleanRule(rule, clean));
    if (dryRun) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // Required here, not at the top: until.js needs this file first.
    const { ABOUT, summary } = require('./summary.js');
    // The summary is written for readers and worked out again each time; it is never read back.
    const written = rules.map((rule) => ({ id: rule.id, text: rule.text, summary: summary(rule), ...rule }));
    const temporary = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, `${JSON.stringify({ version: 1, about: ABOUT, rules: written }, null, 2)}\n`);
    fs.renameSync(temporary, file);
  }

  return {
    root,
    file,
    clean,
    hidden, // true if the file on disk held something the gate hides
    save,
    get rules() {
      return rules;
    },
    find: (id) => rules.find((rule) => rule.id === id),
    add(fields) {
      const rule = cleanRule({ ...fields, id: nextId(rules) }, clean);
      rules.push(rule);
      return rule;
    },
  };
}

module.exports = { STORE, ORIGINS, UNTIL_TYPES, findRoot, today, gitUser, cleanRule, saysSomething, openStore };
