// Each rule in plain words, written next to it in rules.json: why, where it came from, where it
// applies, what it blocks, and whether it still holds. A person or a model reading the file gets
// the answers without knowing the field names. Built only from fields that passed the secret
// gate, and worked out again on every save, so it is never read back.
const { checkSummary } = require('./checks.js');
const { describeUntil } = require('./until.js');

const ABOUT =
  'Rules kept by the never-say-it-twice Claude Code plugin for this project. Each rule has a summary in plain words: ' +
  'why it exists, where it came from, where it applies, what it blocks, and whether it still holds. ' +
  'Rules that apply everywhere are also in the marked section of CLAUDE.md; the others are shown to Claude only where they apply. ' +
  'Change rules by asking Claude, not by editing this file.';

const tick = (value) => `\`${value}\``;
const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim();
const sentence = (text) => {
  const line = oneLine(text);
  return /[.!?]$/.test(line) ? line : `${line}.`;
};

function why(rule) {
  if (rule.why) return sentence(rule.why);
  if (rule.origin === 'claude-md') return 'Not given: the CLAUDE.md line states the rule without a reason.';
  return 'Not given: no reason was said when the rule was saved.';
}

function from(rule) {
  let text;
  if (rule.origin === 'claude-md') {
    text = rule.who
      ? `A line of the project's CLAUDE.md, written by ${rule.who} on ${rule.when} (from git).`
      : `A line of the project's CLAUDE.md, read on ${rule.when}. Who wrote it is not known: it was not committed.`;
  } else if (rule.origin === 'failure') {
    text = `Learned on ${rule.when}, when a command failed in a Claude Code session and passed once this step was done. Kept for ${rule.who || 'the user'}.`;
  } else {
    text = `Said by ${rule.who || 'the user'} in a Claude Code session on ${rule.when}.`;
  }
  if (rule.origin !== 'claude-md' && rule.line) text += ' It is also written as a line of CLAUDE.md.';
  if (rule.replaces) text += ` It replaces the older CLAUDE.md line "${oneLine(rule.replaces.text)}".`;
  return text;
}

function appliesTo(rule) {
  const { paths, keywords } = rule.where;
  const parts = [];
  if (paths.length) parts.push(`when Claude reads, edits or runs a command on files matching ${paths.map(tick).join(', ')}`);
  if (keywords.length) parts.push(`when a message mentions ${keywords.map((word) => `"${word}"`).join(', ')}`);
  if (!parts.length) return 'Everywhere in this project.';
  return `Only ${parts.join(', or ')}. Left out everywhere else.`;
}

function enforced(rule) {
  if (!rule.check) return 'Reminder only: shown to Claude, never blocked.';
  const state = rule.breaks
    ? `Broken ${rule.breaks} time${rule.breaks === 1 ? '' : 's'}, so it is blocked now.`
    : 'Not broken yet: the first break goes through with a warning, and later ones are blocked.';
  return `${checkSummary(rule.check, rule.where.paths)} ${state}`;
}

function status(rule) {
  if (rule.status === 'ended') {
    return rule.ended ? `Ended on ${rule.ended.when}: ${sentence(rule.ended.reason)}` : 'Ended.';
  }
  if (!rule.until) return 'Active, with no end condition.';
  const what = describeUntil(rule.until);
  if (rule.untilSeen?.state === 'met') return `Active. Meant to hold ${what}, but that was already true when it was saved, so it is not ended by itself.`;
  return `Active ${what}, then it ends by itself.`;
}

function summary(rule) {
  return { why: why(rule), from: from(rule), appliesTo: appliesTo(rule), enforced: enforced(rule), status: status(rule) };
}

module.exports = { ABOUT, summary };
