// Rules the person already wrote in CLAUDE.md. Each list item or paragraph outside our own
// section becomes a rule with origin claude-md. CLAUDE.md itself is never changed here.
// Headings, code, comments, tables, blank lines and the like are not rules and are skipped.
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { START, END } = require('./section.js');
const { commandProblem, pathProblem } = require('./checks.js');
const { today } = require('./store.js');
const { topics, sameSentence, sharesMost } = require('./similar.js');
const { spotUntil } = require('./until.js');

const MAX_TEXT = 400;

// The rule-like items in a CLAUDE.md: [{ text, number, end }], its first and last line.
function items(content) {
  const lines = String(content).replace(/^﻿/, '').split(/\r\n|\r|\n/);
  const found = [];
  let current = null; // the item being read: { text, number, end, indent }
  let fence = null; // the opening fence of a code block we are in
  let comment = false;
  let ours = false;
  let blankBefore = true;
  let codeBlock = false; // an indented code block

  const close = () => {
    if (current) found.push(current);
    current = null;
  };

  // YAML front matter at the very top.
  let start = 0;
  if (/^---\s*$/.test(lines[0] || '')) {
    const end = lines.findIndex((line, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(line));
    if (end !== -1) start = end + 1;
  }

  for (let i = start; i < lines.length; i++) {
    const raw = lines[i].replace(/\t/g, '    ');
    let line = raw.trim();

    if (fence) {
      if (line.startsWith(fence.char.repeat(fence.size)) && !line.slice(fence.size).replace(new RegExp(`^\\${fence.char}*`), '').trim()) fence = null;
      continue;
    }
    if (ours) {
      if (line === END) ours = false;
      continue;
    }
    if (line === START) {
      close();
      ours = true;
      continue;
    }
    if (comment) {
      if (line.includes('-->')) comment = false;
      continue;
    }
    const opening = /^(`{3,}|~{3,})/.exec(line);
    if (opening && raw.search(/\S/) < 4) {
      close();
      fence = { char: opening[1][0], size: opening[1].length };
      continue;
    }
    if (!line) {
      close();
      blankBefore = true;
      continue;
    }
    // Indented code: four spaces after a blank line, unless it continues a list.
    const indent = raw.search(/\S/);
    const listItem = /^([-*+]|\d{1,3}[.)])\s+/.test(line);
    if (indent >= 4 && !listItem && (codeBlock || (blankBefore && !lastWasList(lines, i)))) {
      codeBlock = true;
      blankBefore = false;
      continue;
    }
    codeBlock = false;
    const wasBlank = blankBefore;
    blankBefore = false;

    if (line.startsWith('<!--')) {
      close();
      // A comment that ends on this line ends here; anything after it is still read.
      const after = line.includes('-->') ? line.slice(line.indexOf('-->') + 3).trim() : null;
      if (after === null) comment = true;
      if (!after) continue;
      line = after;
    }
    // A list marker with nothing after it.
    if (/^([-*+]|\d{1,3}[.)])$/.test(line)) {
      close();
      blankBefore = true;
      continue;
    }
    // Headings, rules (---), tables, HTML or XML tag lines, imports, link definitions, images.
    const next = (lines[i + 1] || '').trim();
    if (
      /^#{1,6}(\s|$)/.test(line) ||
      /^([-*_])(\s*\1){2,}$/.test(line) ||
      /^\|.*\|?$/.test(line) ||
      /^:?-{3,}:?(\s*\|\s*:?-{3,}:?)+\s*\|?$/.test(line) ||
      /^<\/?[A-Za-z][\w:-]*(\s[^>]*)?\/?>$/.test(line) ||
      /^@[~./\w-]+\S*$/.test(line) ||
      /^\[[^\]]+\]:\s*\S+/.test(line) ||
      /^!\[[^\]]*\]\([^)]*\)$/.test(line)
    ) {
      close();
      continue;
    }
    // A paragraph line underlined with === or --- is a heading.
    if (!listItem && (/^=+\s*$/.test(next) || (/^-+\s*$/.test(next) && !current))) {
      close();
      i++;
      continue;
    }

    const text = line
      .replace(/^(>\s*)+/, '')
      .replace(/^([-*+]|\d{1,3}[.)])\s+(\[[ xX]\]\s+)?/, '')
      .trim();
    if (listItem || /^>/.test(line)) {
      close();
      if (text) current = { text, number: i + 1, end: i + 1, indent };
    } else if (current && (!wasBlank || indent > current.indent)) {
      current.text += ` ${text}`; // a wrapped line goes on with the item
      current.end = i + 1;
    } else {
      close();
      if (text) current = { text, number: i + 1, end: i + 1, indent };
    }
  }
  close();
  return found.map((item) => ({ ...item, text: tidy(item.text) })).filter((item) => /[A-Za-z]{2}/.test(item.text));
}

// Was the last item before line i a list item? (Indented text after it then continues the list.)
function lastWasList(lines, i) {
  for (let j = i - 1; j >= 0; j--) {
    const line = lines[j].trim();
    if (!line) continue;
    return /^([-*+]|\d{1,3}[.)])\s+/.test(line) || lines[j].search(/\S/) >= 2;
  }
  return false;
}

// Plain text: no emphasis outside backticks, no trailing hard breaks, one line.
function tidy(text) {
  return text
    .split(/(`[^`]*`)/)
    .map((part, index) => (index % 2 ? part : part.replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(^|\W)[*_](\S[^*_]*?)[*_](?=\W|$)/g, '$1$2').replace(/<br\s*\/?>/gi, ' ')))
    .join('')
    .replace(/\s+\\$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// A short fingerprint of a line, after the secret gate, so no secret can be worked out from it.
function lineHash(text, clean) {
  return createHash('sha256').update(clean(text.replace(/\s+/g, ' ').trim())).digest('hex').slice(0, 16);
}

const NEG = "never|don't|dont|do not|must not|mustn't|should not|shouldn't|cannot|can't|not allowed to|no one should|nobody should|avoid";
const PATH_VERBS = '(?:hand[- ]?)?(?:edit(?:ing)?|modify(?:ing)?|change|changing|touch(?:ing)?|write(?:\\s+to|\\s+into)?|writing(?:\\s+to)?|update|overwrite|commit(?:\\s+to)?|alter|delete|remove|rename)';
const CMD_VERBS = '(?:run(?:ning)?|use|using|call(?:ing)?|execute|invoke|type)';
const ADVERB = '(?:(?:ever|manually|directly|by hand|yourself)\\s+)?';

function isPathLike(token) {
  if (/\s/.test(token)) return false;
  return /\/|^\*|\*\.|\.[A-Za-z0-9]{1,6}$/.test(token) && !/^(https?|ftp):/.test(token) && !/^\.?\.?$/.test(token);
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A pattern for exactly this command at the start of a command, and its longer forms.
function commandPattern(command) {
  const words = command.trim().split(/\s+/).map(escape);
  return `^${words.join('\\s+')}${/\w$/.test(command.trim()) ? '\\b' : '(?:\\s|$)'}`;
}

// Checks found in the text without a model call: "never edit `X`" and "don't run `Y`".
// What to run instead ("run `Z`") is never forbidden. A check broader than the line is dropped.
function spotCheck(text) {
  const ticks = [...text.matchAll(/`([^`]+)`/g)].map((match) => ({ value: match[1].trim(), at: match.index }));
  const paths = [];
  let command = null;
  let forbiddenUntil = -1;

  const pathRe = new RegExp(`\\b(?:${NEG})\\s+${ADVERB}${PATH_VERBS}\\b[^.;!?\`]{0,40}\`([^\`]+)\`((?:\\s*(?:,|or|and|,\\s*or|,\\s*and)\\s*\`[^\`]+\`)*)`, 'gi');
  for (const match of text.matchAll(pathRe)) {
    const listed = [match[1], ...[...match[2].matchAll(/`([^`]+)`/g)].map((m) => m[1])].map((v) => v.trim());
    for (const value of listed) if (isPathLike(value)) paths.push(value);
    forbiddenUntil = Math.max(forbiddenUntil, match.index + match[0].length);
  }
  const cmdRe = new RegExp(`\\b(?:${NEG})\\s+${ADVERB}${CMD_VERBS}\\s+\`([^\`]+)\``, 'gi');
  for (const match of text.matchAll(cmdRe)) {
    const value = match[1].trim();
    if (!command && !isPathLike(value) && !commandProblem(commandPattern(value), text, [], { strict: true })) command = commandPattern(value);
    forbiddenUntil = Math.max(forbiddenUntil, match.index + match[0].length);
  }

  const kept = paths.filter((glob) => !pathProblem(glob));
  if (!kept.length && !command) return null;
  // What to run instead: a backticked command after the forbidden part, after "run", "use" or "instead".
  const instead = ticks
    .filter((tick) => tick.at >= forbiddenUntil && !isPathLike(tick.value))
    .filter((tick) => /\b(run|use|instead|via|with|call)\b[^`]{0,20}$/i.test(text.slice(Math.max(0, tick.at - 30), tick.at)))
    .map((tick) => tick.value);
  return { paths: kept, command, instead };
}

// Paths in backticks: the paths the line names.
function refsIn(text) {
  return [...text.matchAll(/`([^`\s]+)`/g)].map((match) => match[1]).filter((value) => isPathLike(value) && !/\*/.test(value));
}

function readClaudeMd(root) {
  try {
    return fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
  } catch (error) {
    return error.code === 'ENOENT' ? '' : null;
  }
}

// Who wrote each line of CLAUDE.md, and the day, from git: Map(line number -> { who, when }).
// Only the author's name is read, never the email. A line not committed yet, or a project
// without git, has no entry.
function authors(root) {
  const found = new Map();
  let out;
  try {
    out = execFileSync('git', ['blame', '--line-porcelain', '--', 'CLAUDE.md'], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000, maxBuffer: 16 * 1024 * 1024,
    });
  } catch {
    return found;
  }
  let current = null;
  for (const line of out.split('\n')) {
    const head = /^([0-9a-f]{40}) \d+ (\d+)/.exec(line);
    if (head) current = /^0+$/.test(head[1]) ? null : { number: Number(head[2]) };
    else if (current && line.startsWith('author ')) current.who = line.slice(7).trim();
    else if (current && line.startsWith('author-time ')) {
      const day = new Date(Number(line.slice(12)) * 1000);
      const two = (n) => String(n).padStart(2, '0');
      if (current.who) found.set(current.number, { who: current.who, when: `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}` });
    }
  }
  return found;
}

const GONE = 'line no longer in CLAUDE.md';
const REPLACED = 'replaced by ';

const sameCheck = (a, b) => Boolean(a && b) && JSON.stringify([a.paths, a.command || null]) === JSON.stringify([b.paths, b.command || null]);

function endRule(rule, reason) {
  rule.status = 'ended';
  rule.ended = { when: today(), reason };
}

// The new line that most likely took the place of a replaced one: the only one, else the closest.
function successor(fresh, rule) {
  if (fresh.length === 1) return fresh[0];
  const mine = topics(rule.text);
  const score = (item) => [...topics(item.text)].filter((topic) => mine.has(topic)).length;
  const best = [...fresh].sort((a, b) => score(b) - score(a))[0];
  return best && score(best) ? best : null;
}

// Finishes the replacements nsit named: once the old line is gone, its rule ends and the new one
// stands where it was. Until then the old rule, and its block, stay.
function settleReplacements(store, lines, present, claimed) {
  let changed = false;
  for (const rule of store.rules.filter((r) => r.status === 'active' && r.replaces)) {
    const { line: old, wanted } = rule.replaces;
    const there = present.has(old);
    // A rule whose own wording changed keeps its old line until that line is gone.
    if (rule.line === old && there) continue;
    let now = lines.find((item) => item.line === wanted);
    if (!there && !now) now = successor(lines.filter((item) => !claimed.has(item.line)), rule);
    if (now && rule.line !== now.line) {
      rule.line = now.line;
      claimed.add(now.line);
      if (!rule.check) rule.check = spotCheck(now.text);
      changed = true;
    }
    if (there) continue;
    for (const other of store.rules.filter((r) => r !== rule && r.status === 'active' && r.line === old)) {
      if (sameCheck(other.check, rule.check)) rule.breaks = Math.max(rule.breaks, other.breaks);
      endRule(other, `${REPLACED}${rule.id}`);
    }
    if (rule.line === old) delete rule.line;
    delete rule.replaces;
    changed = true;
  }
  return changed;
}

// What a sentence is about. `npm run <script>` is about the script, not the package manager.
const subject = (text) => topics(text.replace(/`?\b(npm|pnpm|yarn|bun) run [^`\s]*`?/g, ' '));

// The saved rule a new line may say the same as, with no line of its own yet, or undefined.
// Only Claude, asking the person, decides: "never use pnpm" is about pnpm too.
function alikeRule(unplaced, text) {
  const mine = subject(text);
  let best;
  let bestShare = 0;
  for (const rule of unplaced) {
    const theirs = subject(rule.text);
    const shared = [...mine].filter((topic) => theirs.has(topic)).length;
    const share = shared ? shared / Math.min(mine.size, theirs.size) : 0;
    if (share >= 0.5 && share > bestShare) [best, bestShare] = [rule, share];
  }
  return best;
}

// Brings the store in line with CLAUDE.md. Returns { added, ended, linked, alike } and saves if
// anything changed. `linked` are saved rules that a new line turned out to stand for. `alike` are
// new lines that may say the same as a saved rule: [{ rule, saved, number }], for Claude to ask.
function importClaudeMd(store) {
  const content = readClaudeMd(store.root);
  const added = [];
  const ended = [];
  const linked = [];
  const alike = [];
  if (content === null) return { added, ended, linked, alike }; // unreadable: change nothing
  const lines = items(content).map((item) => ({ ...item, line: lineHash(item.text, store.clean) }));
  const present = new Set(lines.map((item) => item.line));
  const claimed = new Set(store.rules.map((rule) => rule.line).filter(Boolean));
  let changed = settleReplacements(store, lines, present, claimed);

  // Lines that are gone end their rules. A line that comes back brings its rule back.
  for (const rule of store.rules.filter((r) => r.line && !r.replaces)) {
    const reason = rule.ended?.reason || '';
    if (rule.status === 'active' && !present.has(rule.line)) {
      endRule(rule, GONE);
      ended.push(rule);
    } else if (rule.status === 'ended' && (reason === GONE || reason.startsWith(REPLACED)) && present.has(rule.line)) {
      rule.status = 'active';
      delete rule.ended;
      changed = true;
    }
  }

  const known = new Set([...claimed, ...store.rules.map((rule) => rule.line).filter(Boolean)]);
  // Who wrote a line, from git: read once, and only when a line needs it.
  let byLine;
  const author = (number) => (byLine ||= authors(store.root)).get(number);
  for (const rule of store.rules.filter((r) => r.origin === 'claude-md' && r.status === 'active' && !r.who)) {
    const item = lines.find((entry) => entry.line === rule.line);
    const found = item && author(item.number);
    if (found) {
      Object.assign(rule, found);
      changed = true;
    }
  }
  for (const item of lines) {
    if (known.has(item.line)) continue;
    known.add(item.line);
    const check = spotCheck(item.text);
    // A line that says what a saved rule says, or that replaced a line about it, stands for that
    // rule: it is not saved twice.
    const unplaced = store.rules.filter((r) => r.status === 'active' && r.origin !== 'claude-md' && !r.line && !r.replaces);
    const fits = (rule) => !check || sameCheck(check, rule.check);
    let saved = unplaced.find((rule) => sameSentence(rule, item.text) && fits(rule));
    if (!saved) {
      saved = unplaced.find((rule) => fits(rule) && sharesMost(rule, item.text) && ended.some((old) => [...topics(old.text)].some((topic) => topics(rule.text).has(topic))));
      if (saved) for (const old of ended.filter((r) => [...topics(r.text)].some((topic) => topics(saved.text).has(topic)))) old.ended.reason = `${REPLACED}${saved.id}`;
    }
    if (saved) {
      saved.line = item.line;
      linked.push(saved);
      continue;
    }
    // A reworded line with the same check keeps the count of the line it replaced.
    const before = ended.find((rule) => rule.check && check && sameCheck(rule.check, check));
    const rule = store.add({
      text: item.text.length > MAX_TEXT ? `${item.text.slice(0, MAX_TEXT - 1)}…` : item.text,
      who: '',
      ...author(item.number),
      origin: 'claude-md',
      check,
      until: spotUntil(item.text),
      refs: refsIn(item.text),
      breaks: before ? before.breaks : 0,
      line: item.line,
    });
    added.push(rule);
    // Only a line new since the last import gets here, so the person is asked once.
    const like = alikeRule(unplaced, item.text);
    if (like) alike.push({ rule, saved: like, number: item.number });
  }
  if (added.length || ended.length || linked.length || changed) store.save();
  return { added, ended, linked, alike };
}

// For a change to CLAUDE.md: the rules with a check whose line would be gone afterwards.
function checkedLinesRemoved(store, before, after) {
  const hashes = (content) => new Set(items(content).map((item) => lineHash(item.text, store.clean)));
  const old = hashes(before);
  const now = hashes(after);
  return store.rules.filter((rule) => rule.line && rule.status === 'active' && rule.check && old.has(rule.line) && !now.has(rule.line));
}

module.exports = { items, lineHash, spotCheck, commandPattern, refsIn, readClaudeMd, importClaudeMd, checkedLinesRemoved, GONE };
