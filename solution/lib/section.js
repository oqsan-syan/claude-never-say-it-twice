// The managed section of CLAUDE.md, generated from the store. Nothing here writes the file:
// Claude makes the change with its own tools, so the person approves it.
const fs = require('node:fs');
const path = require('node:path');
const { describeUntil } = require('./until.js');

const START = '<!-- never-say-it-twice:start -->';
const END = '<!-- never-say-it-twice:end -->';
const TITLE = '## Agreed in this project';
// Says where the rest is, so a reader of CLAUDE.md knows this is not every rule.
const NOTE = 'Rules that apply everywhere, with who agreed them, when and why. Rules for certain files or topics are kept in `.claude/never-say-it-twice/rules.json` and shown only where they apply.';

const isScoped = (rule) => rule.where.paths.length > 0 || rule.where.keywords.length > 0;

const oneLine = (text) => text.replace(/<!--|-->/g, '').replace(/\s+/g, ' ').trim();

// Does the rule's own sentence already give the reason? Then it is not written twice
// ("… because Jest was too slow. Why: Jest was too slow.").
const words = (text) => text.toLowerCase().replace(/[^a-z0-9:]+/g, ' ').trim();
const saysAlready = (text, why) => words(why).length > 0 && ` ${words(text)} `.includes(` ${words(why)} `);

// A rule on one line, with the reason, who said it and when.
function ruleLine(rule) {
  const parts = [`- ${oneLine(rule.text)}`];
  if (rule.why && !saysAlready(rule.text, rule.why)) parts.push(`Why: ${oneLine(rule.why).replace(/\.$/, '')}.`);
  parts.push(`(${oneLine(rule.who) || 'the user'}, ${rule.when})`);
  if (rule.until) parts.push(`Holds ${describeUntil(rule.until)}.`);
  return parts.join(' ');
}

// Only rules that apply everywhere. A rule that is a line of CLAUDE.md (imported or linked), or is
// waiting to replace one, is not written a second time.
const inSection = (rule) => rule.status === 'active' && rule.origin !== 'claude-md' && !rule.line && !rule.replaces && !isScoped(rule);

function renderSection(rules) {
  const lines = rules.filter(inSection).map(ruleLine);
  return lines.length ? [START, TITLE, NOTE, ...lines, END].join('\n') : '';
}

// What CLAUDE.md holds now: the section, '' if there is none, null if the markers are broken.
function currentSection(content) {
  const lines = content.split(/\r?\n/).map((line) => line.trimEnd());
  const starts = lines.flatMap((line, i) => (line.trim() === START ? [i] : []));
  const ends = lines.flatMap((line, i) => (line.trim() === END ? [i] : []));
  if (!starts.length && !ends.length) return '';
  if (starts.length !== 1 || ends.length !== 1 || ends[0] < starts[0]) return null;
  return lines.slice(starts[0], ends[0] + 1).join('\n');
}

// What Claude should do to CLAUDE.md, or '' if it is up to date.
function sectionChange(root, rules) {
  const file = path.join(root, 'CLAUDE.md');
  let content = null;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') return '';
  }
  const wanted = renderSection(rules);
  const current = currentSection(content || '');
  if (current === wanted) return '';

  if (current === null) {
    return `The never-say-it-twice markers in ${file} are broken. Leave one start and one end marker around this, and nothing else of yours:\n${wanted || `${START}\n${END}`}`;
  }
  if (!wanted) {
    return `Now remove this section from ${file} with your Edit tool, markers included:\n${current}`;
  }
  if (content === null) return `Now create ${file} with your Write tool, with exactly this:\n${wanted}`;
  if (current) {
    return `Now update ${file} with your Edit tool: replace the old section, from its start marker to its end marker, with exactly this:\n${wanted}`;
  }
  return `Now add this at the end of ${file} with your Edit tool, exactly as it is, and change no other line:\n${wanted}`;
}

module.exports = { START, END, isScoped, ruleLine, renderSection, currentSection, sectionChange };
