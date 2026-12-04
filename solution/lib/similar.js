// Dedup and contradiction lookup, without a model call. Only the obvious case (the same sentence)
// is decided here; anything merely similar is shown to Claude to judge.
const fs = require('node:fs');
const path = require('node:path');

const FILLER = new Set('please always remember that this here we our us the a an should must do just'.split(' '));
const COMMON = new Set(
  ('use used using run not to in on for of and or is are be with from instead of it its them they ' +
    'file files code add new keep when before after only any all no never src lib js ts jsx tsx json md')
    .split(' '),
);

// The sentence as an ordered list of words. Order matters: "pnpm, not npm" is not "npm, not pnpm".
function words(text) {
  return text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\b(don't|do not|never)\b/g, 'not')
    .split(/\s+/)
    .map((word) => word.replace(/^[`"'(]+|[`"'),.;:!?]+$/g, ''))
    .filter((word) => word && !FILLER.has(word));
}

// The words that say what a sentence is about.
function topics(text) {
  const found = new Set();
  for (const word of text.toLowerCase().split(/[^a-z0-9]+/)) {
    const single = word.length > 3 ? word.replace(/s$/, '') : word;
    if (single.length > 1 && !FILLER.has(word) && !COMMON.has(word) && !COMMON.has(single)) found.add(single);
  }
  return found;
}

const sameList = (a, b) => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');

function isSameRule(rule, candidate) {
  if (words(rule.text).join(' ') !== words(candidate.text).join(' ')) return false;
  const paths = candidate.where?.paths || [];
  return !paths.length || sameList(paths, rule.where.paths);
}

function isRelated(rule, candidate) {
  const mine = topics(candidate.text);
  const theirs = topics(rule.text);
  const shared = [...mine].filter((topic) => theirs.has(topic)).length;
  if (shared && shared / Math.min(mine.size, theirs.size) >= 0.5) return true;
  return (candidate.refs || []).some((ref) => rule.refs.includes(ref));
}

// Lines of CLAUDE.md, outside our own section, that may be about the same thing.
function relatedLines(root, candidate) {
  let content;
  try {
    content = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
  } catch {
    return [];
  }
  const mine = topics(candidate.text);
  const found = [];
  let skip = false;
  let fence = false;
  content.split(/\r?\n/).forEach((line, index) => {
    if (line.includes('never-say-it-twice:start')) skip = true;
    if (line.includes('never-say-it-twice:end')) {
      skip = false;
      return;
    }
    if (/^\s*```/.test(line)) fence = !fence;
    if (skip || fence || !line.trim() || /^\s*(#|```|<!--)/.test(line)) return;
    const named = (candidate.refs || []).some((ref) => line.includes(ref));
    if (named || [...topics(line)].some((topic) => mine.has(topic))) found.push({ number: index + 1, text: line.trim() });
  });
  return found.slice(0, 5);
}

module.exports = { words, topics, isSameRule, isRelated, relatedLines };
