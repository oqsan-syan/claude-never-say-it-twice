// Rules the person already wrote in CLAUDE.md. Each list item or paragraph outside our own
// section becomes a rule with origin claude-md. CLAUDE.md itself is never changed here.
// Headings, code, comments, tables, blank lines and the like are not rules and are skipped.
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { START, END } = require('./section.js');
const { commandProblem, pathProblem } = require('./checks.js');
const { today } = require('./store.js');

const MAX_TEXT = 400;

// The rule-like items in a CLAUDE.md: [{ text, number }], number being the first line.
function items(content) {
  const lines = String(content).replace(/^﻿/, '').split(/\r\n|\r|\n/);
  const found = [];
  let current = null; // the item being read: { text, number, indent }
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
      if (text) current = { text, number: i + 1, indent };
    } else if (current && (!wasBlank || indent > current.indent)) {
      current.text += ` ${text}`; // a wrapped line goes on with the item
    } else {
      close();
      if (text) current = { text, number: i + 1, indent };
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
    if (!command && !isPathLike(value) && !commandProblem(commandPattern(value), text, [])) command = commandPattern(value);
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

const GONE = 'line no longer in CLAUDE.md';

// Brings the store in line with CLAUDE.md. Returns { added, ended } and saves if anything changed.
function importClaudeMd(store) {
  const content = readClaudeMd(store.root);
  if (content === null) return { added: [], ended: [] }; // unreadable: change nothing
  const lines = items(content).map((item) => ({ ...item, line: lineHash(item.text, store.clean) }));
  const present = new Set(lines.map((item) => item.line));
  const imported = store.rules.filter((rule) => rule.origin === 'claude-md');
  const added = [];
  const ended = [];
  let changed = false;

  // Lines that are gone end their rules. A line that comes back brings its rule back.
  for (const rule of imported) {
    if (rule.status === 'active' && !present.has(rule.line)) {
      rule.status = 'ended';
      rule.ended = { when: today(), reason: GONE };
      ended.push(rule);
    } else if (rule.status === 'ended' && rule.ended?.reason === GONE && present.has(rule.line)) {
      rule.status = 'active';
      delete rule.ended;
      changed = true;
    }
  }

  const known = new Set(imported.map((rule) => rule.line));
  for (const item of lines) {
    if (known.has(item.line)) continue;
    known.add(item.line);
    const check = spotCheck(item.text);
    // A reworded line with the same check keeps the count of the line it replaced.
    const before = ended.find((rule) => rule.check && check && JSON.stringify(rule.check.paths) === JSON.stringify(check.paths) && (rule.check.command || null) === check.command);
    const rule = store.add({
      text: item.text.length > MAX_TEXT ? `${item.text.slice(0, MAX_TEXT - 1)}…` : item.text,
      who: '',
      origin: 'claude-md',
      check,
      refs: refsIn(item.text),
      breaks: before ? before.breaks : 0,
      line: item.line,
    });
    added.push(rule);
  }
  if (added.length || ended.length || changed) store.save();
  return { added, ended };
}

// For a change to CLAUDE.md: the imported rules with a check whose line would be gone afterwards.
function checkedLinesRemoved(store, before, after) {
  const hashes = (content) => new Set(items(content).map((item) => lineHash(item.text, store.clean)));
  const old = hashes(before);
  const now = hashes(after);
  return store.rules.filter((rule) => rule.origin === 'claude-md' && rule.status === 'active' && rule.check && old.has(rule.line) && !now.has(rule.line));
}

module.exports = { items, lineHash, spotCheck, commandPattern, refsIn, readClaudeMd, importClaudeMd, checkedLinesRemoved, GONE };
