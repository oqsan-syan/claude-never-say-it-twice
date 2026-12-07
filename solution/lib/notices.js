// What Claude and the person are told about rules that ended, may have ended, or name paths that
// are gone. Nothing here changes a file: every change is offered first and made after a yes.
const { sectionChange } = require('./section.js');
const { items, lineHash, readClaudeMd } = require('./claude-md.js');
const { describeUntil } = require('./until.js');

const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim();

const PATH_NOTE = '`nsit` is on your PATH, not on the person\'s: never tell them to run it themselves.';

// Rules whose end condition was just met.
function endedNotice(store, ended) {
  if (!ended.length) return '';
  const lines = ['ENDED just now. Tell the person each of these in one line, with how you know:'];
  const content = readClaudeMd(store.root) || '';
  const found = items(content).map((item) => ({ ...item, line: lineHash(item.text, store.clean) }));
  for (const { rule } of ended) {
    lines.push(`- ${rule.id} "${oneLine(rule.text)}" no longer applies and blocks nothing: ${rule.ended.reason}. If the person says that is wrong, run \`nsit update ${rule.id} --reopen\`.`);
    const item = rule.line && found.find((one) => one.line === rule.line);
    if (item) lines.push(`  It is line ${item.number} of CLAUDE.md. Ask the person whether to remove that line, and remove it only after they say yes.`);
  }
  const change = sectionChange(store.root, store.rules);
  if (change) lines.push(`CLAUDE.md still lists an ended rule in the never-say-it-twice section. Ask the person whether to update it, and do this only after they say yes:\n${change}`);
  lines.push(`If they say no, leave CLAUDE.md as it is and don't ask again. ${PATH_NOTE}`);
  return lines.join('\n');
}

// Conditions that need the person: probably met, impossible to tell, or met from the start.
function openNotice(open) {
  const lines = open
    .filter((one) => one.met !== 'no')
    .map(({ rule, met, why }) => {
      const state = met === 'probably' ? `it is probably met (${why}), so ask the person whether the rule is over` : met === 'already' ? why : `it can't be told whether it is met (${why})`;
      return `- ${rule.id} "${oneLine(rule.text)}", ${describeUntil(rule.until)}: ${state}.`;
    });
  if (!lines.length) return '';
  return [`End conditions that were not acted on. These rules still apply. Only when the person says one is over, run \`nsit end <id>\` (Claude Code asks them to approve it for a rule with a check). ${PATH_NOTE}`, ...lines].join('\n');
}

// New lines of CLAUDE.md that may say the same as a saved rule. Asked once: the import reports a
// line only the first time it sees it.
function alikeNotice(store, alike) {
  if (!alike.length) return '';
  const lines = ['NEW IN CLAUDE.md: a line that may say the same as a rule saved earlier. In your first reply, whatever the task, ask the person about each, once, naming both in their own words:'];
  for (const { saved, number, rule } of alike) {
    const from = `${saved.who || 'the user'}, ${saved.when}`;
    lines.push(`- line ${number} "${oneLine(store.clean(rule.text))}" and the saved rule "${oneLine(saved.text)}" (${from}; for nsit: line ${number}, ${saved.id}).`);
  }
  lines.push(
    'If they say it is the same rule: `nsit update <saved id> --same-as-line <line>`, then do what it prints. For a rule with a check, Claude Code asks them to approve it.',
    'If the line changes or contradicts the saved rule, ask which one holds, and change nothing until they say.',
    `If they say the two are different, or don't answer, leave both as they are and don't ask again. ${PATH_NOTE}`,
  );
  return lines.join('\n');
}

function place({ rule, number }) {
  if (number) return `line ${number} of CLAUDE.md (${rule.id})`;
  return `rule ${rule.id} "${oneLine(rule.text)}"`;
}

// Rules that name a path which is not there.
function staleNotice(stale) {
  if (!stale.length) return '';
  const lines = ['STALE: these rules name a path that is not in the project. They still apply, and what they block stays blocked.'];
  for (const one of stale.slice(0, 8)) {
    const hint = one.renamed ? ` git shows it is now \`${one.renamed}\`.` : one.nearby.length ? ` Files now in that folder: ${one.nearby.join(', ')} (look before you pick one).` : '';
    const check = one.rule.check ? ' This rule has a check: the new sentence needs it too (--deny-path), and Claude Code asks the person.' : '';
    lines.push(`- ${place(one)} names \`${one.ref}\`, which is not there.${hint}${check}`);
  }
  lines.push(
    'In your first reply, whatever the task: tell the person which line or rule is stale, name the missing file or folder, and write the new sentence you propose. Change nothing for it yet: no `nsit` command and no edit of CLAUDE.md, until they say yes.',
    'Propose it once per session: if you already did earlier in this session, do not bring it up again unless the person answers or asks.',
    'After a yes: `nsit update <id> --text \'<new sentence>\'`, then make the edit it prints, and no other.',
    'After a no: `nsit update <id> --keep-ref \'<the missing path>\'`, so it is not raised again.',
  );
  return lines.join('\n');
}

// The one-line messages shown to the person by Claude Code itself.
// A rule's own words, short enough for one line on screen.
const shortText = (text) => {
  const line = oneLine(text);
  return line.length > 120 ? `${line.slice(0, 117).trimEnd()}...` : line;
};

function personMessage(ended, stale) {
  const parts = ended.map(({ rule }) => `${rule.id} has ended: "${shortText(rule.text)}" (${rule.ended.reason}). Ask Claude to bring it back if that is wrong.`);
  parts.push(...stale.slice(0, 4).map((one) => `${place(one)} names \`${one.ref}\`, which is not there.`));
  return parts.length ? `never-say-it-twice: ${parts.join(' ')}` : '';
}

module.exports = { endedNotice, openNotice, staleNotice, alikeNotice, personMessage };
