// One rule, one place in CLAUDE.md. A saved rule can replace a line the person wrote, or be the
// same as one. Also: which lines of CLAUDE.md a change would alter without nsit having named them.
// Nothing here writes CLAUDE.md.
const { items, lineHash, readClaudeMd } = require('./claude-md.js');
const { START, END, ruleLine, renderSection, currentSection } = require('./section.js');
const { topics } = require('./similar.js');
const { today } = require('./store.js');

const split = (content) => String(content).replace(/^﻿/, '').split(/\r\n|\r|\n/);

const hashed = (store, content) => items(content).map((item) => ({ ...item, line: lineHash(item.text, store.clean) }));

// The CLAUDE.md item that covers line `number`, outside our own section, or null.
function itemAt(store, number) {
  const content = readClaudeMd(store.root) || '';
  return hashed(store, content).find((item) => number >= item.number && number <= item.end) || null;
}

const rulesOn = (store, line) => store.rules.filter((rule) => rule.status !== 'ended' && rule.line === line);

// The rules behind line `number` of CLAUDE.md.
function rulesAtLine(store, number) {
  const item = itemAt(store, number);
  return item ? rulesOn(store, item.line) : [];
}

// Items that may be about the same thing as a rule. `npm run <script>` is about the script, not
// about the package manager, so it does not count.
function relatedItems(store, rule) {
  const subject = (text) => topics(text.replace(/`(npm|pnpm|yarn|bun) run [^`]*`/g, ' '));
  const mine = subject(rule.text);
  return hashed(store, readClaudeMd(store.root) || '')
    .filter((item) => item.line !== rule.line)
    .filter((item) => (rule.refs || []).some((ref) => item.text.includes(ref)) || [...subject(item.text)].some((topic) => mine.has(topic)))
    .slice(0, 5);
}

// The line that takes the place of `oldFirstLine`: the rule, with the old bullet or number.
function newLine(rule, oldFirstLine) {
  const [prefix] = /^\s*(?:(?:[-*+]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?|>\s*)?/.exec(oldFirstLine);
  return `${prefix}${ruleLine(rule).slice(2)}`;
}

// Records that `rule` is to replace the item with this hash. Returns false if there is none.
function planReplacement(store, rule, line) {
  const content = readClaudeMd(store.root) || '';
  const item = hashed(store, content).find((found) => found.line === line);
  if (!item) return false;
  const [made] = items(newLine(rule, split(content)[item.number - 1]));
  if (!made) return false;
  const wanted = lineHash(made.text, store.clean);
  if (wanted === line) return false;
  rule.replaces = { line, wanted, text: item.text };
  return true;
}

// The edit Claude is to make for a planned replacement, or '' if the old line is not there.
function replacementEdit(store, rule) {
  if (!rule.replaces) return '';
  const content = readClaudeMd(store.root) || '';
  const found = hashed(store, content);
  const item = found.find((one) => one.line === rule.replaces.line);
  if (!item || found.some((one) => one.line === rule.replaces.wanted)) return '';
  const lines = split(content);
  return [
    `Now change CLAUDE.md with your Edit tool. Replace line ${item.number}:`,
    store.clean(lines.slice(item.number - 1, item.end).join('\n')),
    'with exactly this:',
    newLine(rule, lines[item.number - 1]),
    `Change nothing else in the file, and add ${rule.id} nowhere else. The person approves the edit. If they say no, leave the file as it is and don't ask again: ${rule.id} is saved and is followed instead of that line.`,
  ].join('\n');
}

// `rule` and the CLAUDE.md item say the same: the line is its one place. Rules that were behind
// the line end, and what they blocked moves to `rule`.
function sameAs(store, rule, item) {
  for (const other of rulesOn(store, item.line).filter((r) => r !== rule)) {
    if (other.check) {
      const mine = rule.check;
      rule.check = mine
        ? {
            paths: [...new Set([...other.check.paths, ...mine.paths])],
            command: other.check.command || mine.command,
            instead: [...new Set([...other.check.instead, ...mine.instead])],
          }
        : other.check;
      rule.where = { paths: [], keywords: [] }; // the line applies everywhere
      rule.breaks = Math.max(rule.breaks, other.breaks);
    }
    rule.why ||= other.why;
    other.status = 'ended';
    other.ended = { when: today(), reason: `same line as ${rule.id}` };
  }
  rule.line = item.line;
  delete rule.replaces;
}

// Our section's lines, and every other line that is not blank.
function parts(content) {
  const lines = split(content).map((line) => line.trimEnd());
  const section = currentSection(lines.join('\n'));
  const start = section ? lines.findIndex((line) => line.trim() === START) : -1;
  const end = section ? lines.findIndex((line) => line.trim() === END) : -1;
  const outside = lines
    .map((text, index) => ({ text, number: index + 1 }))
    .filter(({ text, number }) => text && !(start !== -1 && number > start && number <= end + 1) && ![START, END].includes(text.trim()));
  return { section: section || '', outside };
}

// The existing lines a change from `before` to `after` would alter or remove, other than the ones
// nsit named: a planned replacement made with its exact new line, and our own section made into
// exactly what nsit prints. Adding lines is not counted.
function unnamedChanges(store, before, after) {
  const old = parts(before);
  const now = parts(after);
  const made = new Set(hashed(store, after).map((item) => item.line));
  const named = new Set(store.rules.filter((rule) => rule.status === 'active' && rule.replaces && made.has(rule.replaces.wanted)).map((rule) => rule.replaces.line));
  const allowed = new Set();
  for (const item of hashed(store, before)) {
    if (named.has(item.line)) for (let n = item.number; n <= item.end; n++) allowed.add(n);
  }

  const left = new Map();
  for (const { text } of now.outside) left.set(text, (left.get(text) || 0) + 1);
  const changed = [];
  for (const { text, number } of old.outside) {
    if (allowed.has(number)) continue;
    if (left.get(text)) left.set(text, left.get(text) - 1);
    else changed.push(text);
  }
  if (old.section && old.section !== now.section && now.section !== renderSection(store.rules)) {
    const kept = new Set(split(now.section));
    changed.push(...split(old.section).filter((line) => !kept.has(line)));
  }
  return changed;
}

module.exports = { itemAt, rulesAtLine, relatedItems, planReplacement, replacementEdit, sameAs, unnamedChanges };
