// Which rules belong to what is happening now: the files a tool call reads or writes, and the
// words of the person's message. Nothing here writes anything, and the message is never kept.
const { matches, relative } = require('./paths.js');
const { WRITE_TOOLS, checkSummary } = require('./checks.js');
const { ruleLine } = require('./section.js');

const LIMIT = 9000; // hook context is capped at 10,000 characters

const line = (rule) => ruleLine(rule) + (rule.check ? ` ${checkSummary(rule.check, rule.where.paths)}` : '');

function listed(header, rules) {
  const lines = [header];
  let room = LIMIT - header.length;
  for (const rule of [...rules].reverse()) {
    const next = line(rule); // newest first
    room -= next.length + 1;
    if (room < 0) {
      lines.push('- more rules are not shown: run `nsit list`.');
      break;
    }
    lines.push(next);
  }
  return lines.join('\n');
}

// The project paths a tool call reads, writes or names.
function filesOf(input, action, root) {
  const field = input.tool_name === 'Read' ? 'file_path' : WRITE_TOOLS[input.tool_name];
  if (field) {
    const rel = relative(root, input.tool_input?.[field], input.cwd || root);
    return rel ? [rel] : [];
  }
  return action.bash.flatMap((entry) => [...entry.args, ...entry.writes]);
}

// The note for a tool call that touches files some rules are limited to, or ''.
function scopeNote(rules, input, action, root) {
  const files = filesOf(input, action, root);
  const hit = new Set();
  const found = rules.filter((rule) => {
    if (rule.status !== 'active') return false;
    const mine = files.filter((rel) => rule.where.paths.some((glob) => matches(rel, glob)));
    for (const rel of mine) hit.add(rel);
    return mine.length > 0;
  });
  if (!found.length) return '';
  const names = [...hit].slice(0, 3).map((rel) => `\`${rel}\``).join(', ');
  const late = WRITE_TOOLS[input.tool_name] ? ' This arrives with the result of your call: if what you just wrote breaks one, fix it now.' : '';
  return listed(`never-say-it-twice: rules agreed for ${names}. Follow them in what you write there.${late}`, found);
}

// Is the keyword in the message, as a whole word, in any case, with or without a plural s?
function says(prompt, keyword) {
  const body = keyword.trim().replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/\s+/g, '\\s+');
  return Boolean(body) && new RegExp(`(?<![\\p{L}\\p{N}_])${body}s?(?![\\p{L}\\p{N}_])`, 'iu').test(prompt);
}

// The note for a message that uses a rule's keyword, or ''.
function promptNote(rules, prompt) {
  if (typeof prompt !== 'string') return '';
  const found = rules.filter((rule) => rule.status === 'active' && rule.where.keywords.some((word) => says(prompt, word)));
  if (!found.length) return '';
  return listed('never-say-it-twice: rules agreed on what this message is about. Follow them:', found);
}

module.exports = { scopeNote, promptNote, says };
