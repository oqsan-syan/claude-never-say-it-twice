// What the hooks decide about one tool call. Before it runs (PreToolUse): deny, ask the person,
// allow, or nothing, and add the rules limited to the files it touches. After it ran (PostToolUse
// and PostToolUseFailure): count the rules it broke.
const fs = require('node:fs');
const path = require('node:path');
const { STORE, findRoot, openStore } = require('./store.js');
const { createGate } = require('./secrets.js');
const { WRITE_TOOLS, actionOf, judge, touches, checkSummary } = require('./checks.js');
const { scopeNote } = require('./scope.js');
const { wouldLoosen } = require('./cli.js');
const { checkedLinesRemoved, importClaudeMd } = require('./claude-md.js');
const { rulesAtLine, unnamedChanges } = require('./link.js');
const { sectionChange } = require('./section.js');
const { real, matches } = require('./paths.js');
const { isSingleNsitCommand } = require('./nsit-command.js');
const { learn } = require('./lessons.js');
const { settle, describeUntil } = require('./until.js');
const { endedNotice, alikeNotice, personMessage } = require('./notices.js');

const STORE_DIR = path.dirname(STORE).split(path.sep).join('/');

const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim();

function source(rule) {
  return rule.origin === 'claude-md' ? `from CLAUDE.md${rule.who ? `, written by ${rule.who} on ${rule.when}` : ''}` : `${rule.who || 'the user'}, ${rule.when}`;
}

function ruleRef(rule) {
  const why = rule.why ? ` Why: ${oneLine(rule.why).replace(/\.$/, '')}.` : '';
  const check = rule.check ? ` ${checkSummary(rule.check, rule.where.paths)}` : '';
  return `rule ${rule.id}, in the person's words: "${oneLine(rule.text)}" (${source(rule)}).${why}${check}`;
}

// A rule as the person sees it in a prompt: id, words, who, when and why, then what it blocks.
function promptRef(rule) {
  const who = rule.origin === 'claude-md' ? `from CLAUDE.md${rule.who ? `, ${rule.who}, ${rule.when}` : ''}` : `${rule.who || 'the user'}, ${rule.when}`;
  const why = rule.why ? `; why: ${oneLine(rule.why).replace(/\.$/, '')}` : '';
  const check = rule.check ? ` ${checkSummary(rule.check, rule.where.paths)}` : '';
  return `rule ${rule.id}, "${oneLine(rule.text)}" (${who}${why}).${check}`;
}

// If the person can't approve (a run with no one to ask), Claude must not send them to a terminal.
const PERSON = ' If this is not approved, do not tell the person to do it themselves (nsit is not on their PATH): they can ask you again and approve it at the prompt.';


// The text Claude gets when an action is blocked. The person sees it too.
function denyReason(rules, open = []) {
  const waiting = (rule) => {
    const one = open.find((item) => item.rule.id === rule.id);
    if (!one) return '';
    return ` It applies ${describeUntil(rule.until)} (${one.why}). If the person says that has happened, run \`nsit end ${rule.id}\`.`;
  };
  const lines = rules.map((rule) => `Blocked by never-say-it-twice: ${ruleRef(rule)} It was already broken ${rule.breaks} time${rule.breaks === 1 ? '' : 's'}, so it is now blocked.${waiting(rule)}`);
  lines.push(
    'Do not try another way to do the same thing (another tool, sed, a script, a copy). In your reply, tell the person which rule blocked it, why (the reason in words, when the rule has one) and what to do instead. ' +
      'If the person says the rule is wrong, they can ask you to end it or make it a reminder only; you then run `nsit end <id>` or `nsit update <id> --reminder-only`, and Claude Code asks them to approve that command. nsit is not on their PATH, so never tell them to run it themselves. Never change the rule unless they ask.',
  );
  return lines.join('\n');
}

// --- secrets written by hand into files Claude Code reads back ---

function isMemoryFile(file) {
  const parts = path.resolve(file).split(path.sep);
  const name = parts.at(-1);
  return /^(CLAUDE|CLAUDE\.local|MEMORY)\.md$/i.test(name) || parts.includes('.claude');
}

// The new text a file tool would write. For Write, only the lines not already in the file.
function newText(input) {
  const tool = input.tool_input || {};
  if (input.tool_name === 'Edit') return tool.new_string || '';
  if (input.tool_name === 'MultiEdit') return (tool.edits || []).map((edit) => edit.new_string || '').join('\n');
  if (input.tool_name === 'NotebookEdit') return tool.new_source || '';
  if (input.tool_name === 'Write') {
    let old = '';
    try {
      old = fs.readFileSync(path.resolve(input.cwd || '.', tool.file_path), 'utf8');
    } catch {
      // a new file
    }
    const had = new Set(old.split(/\r?\n/));
    return String(tool.content || '').split(/\r?\n/).filter((line) => !had.has(line)).join('\n');
  }
  return '';
}

function secretWrite(input, root, clean) {
  const field = WRITE_TOOLS[input.tool_name];
  if (field) {
    const file = input.tool_input?.[field];
    if (typeof file !== 'string' || !isMemoryFile(path.resolve(input.cwd || root, file))) return null;
    const text = newText(input);
    return clean(text) === text ? null : file;
  }
  if (input.tool_name === 'Bash') {
    const command = String(input.tool_input?.command || '');
    if (!/CLAUDE(\.local)?\.md|MEMORY\.md|\.claude\b/i.test(command) || isSingleNsitCommand(command)) return null;
    return clean(command) === command ? null : 'a CLAUDE.md, memory or .claude file';
  }
  return null;
}

// --- changes that loosen a rule: only the person may approve them ---

// The words of an nsit call, however it was started, or null.
function nsitWords(entry) {
  if (entry.name === 'nsit') return entry.words.slice(1);
  if (entry.name === 'node' && /(^|\/)bin\/nsit$/.test(entry.words[1] || '')) return entry.words.slice(2);
  return null;
}

// The rule with a check that an nsit call in this command would end, loosen or narrow, or null.
// `unclear` is true when the shell fills in part of the call, so its effect can't be known.
function nsitLoosening(store, entries, command) {
  const checked = store.rules.filter((rule) => rule.check && rule.status !== 'ended');
  if (!checked.length) return null;
  const literal = isSingleNsitCommand(command);
  for (const entry of entries) {
    const words = nsitWords(entry);
    if (!words) continue;
    const [sub, ...rest] = words;
    const named = store.find(rest.find((word) => /^r\d+$/.test(word)));
    const flagged = rest.some((word) => /^--(reminder-only|reset-count|deny-path|deny-command|until|same-as-line)(=|$)/.test(word));
    if (named?.check && (sub === 'end' || (sub === 'update' && flagged))) return { rule: named };
    const unknownId = (sub === 'end' || sub === 'update') && !rest.some((word) => /^r\d+$/.test(word));
    if (unknownId || (!literal && words.some((word) => /[$`]/.test(word)) && /\$[A-Za-z_({]|`/.test(command.replace(/'[^']*'/g, '')))) {
      return { rule: checked[0], unclear: true };
    }
    // A CLAUDE.md line behind a check: replacing it or merging into it ends that rule. Looked up
    // here too, as the rule named may only be made by an earlier part of the same command.
    // --replaces-line on a rule with a check of its own loosens nothing, so it is not in `flagged`
    // above. --same-as-line is: joining a line onto a checked rule is the person's call.
    for (let i = 0; i < rest.length; i++) {
      const flag = /^--(?:replaces-line|same-as-line)(?:=(.*))?$/.exec(rest[i]);
      const behind = flag && rulesAtLine(store, Number(flag[1] ?? rest[i + 1])).find((r) => r.check);
      if (behind) return { rule: behind };
    }
    const rule = wouldLoosen(words, entry.cwd);
    if (rule) return { rule };
  }
  return null;
}

const isClaudeMd = (rel) => !rel.includes('/') && matches(rel, 'CLAUDE.md'); // the project's own

// Does a simple command name CLAUDE.md as something it writes, removes or may change?
const changesClaudeMd = (entry) => entry.writes.some(isClaudeMd) || (!entry.readOnly && entry.name !== 'nsit' && entry.targets.some(isClaudeMd));

// CLAUDE.md before and after a file tool ran, with plain line ends.
function claudeMdAfter(input, file) {
  const plain = (text) => String(text ?? '').replace(/\r\n/g, '\n');
  let content = '';
  try {
    content = plain(fs.readFileSync(file, 'utf8'));
  } catch {
    // a new file
  }
  const tool = input.tool_input || {};
  const apply = (text, edit) => {
    if (typeof edit.old_string !== 'string' || !text.includes(plain(edit.old_string))) return text;
    const [old, now] = [plain(edit.old_string), plain(edit.new_string)];
    return edit.replace_all ? text.split(old).join(now) : text.replace(old, () => now);
  };
  if (input.tool_name === 'Write') return { before: content, after: plain(tool.content) };
  if (input.tool_name === 'Edit') return { before: content, after: apply(content, tool) };
  if (input.tool_name === 'MultiEdit') return { before: content, after: (tool.edits || []).reduce(apply, content) };
  return { before: content, after: content };
}

const quoted = (store, lines) => {
  const shown = lines.slice(0, 3).map((line) => `"${store.clean(oneLine(line)).slice(0, 160)}"`);
  return shown.join(', ') + (lines.length > 3 ? ` and ${lines.length - 3} more` : '');
};

// Why a change to CLAUDE.md needs the person, or null.
function claudeMdChange(store, input, action) {
  if (WRITE_TOOLS[input.tool_name] && action.files.some(isClaudeMd)) {
    const { before, after } = claudeMdAfter(input, path.join(store.root, 'CLAUDE.md'));
    const removed = checkedLinesRemoved(store, before, after);
    const changed = unnamedChanges(store, before, after);
    const parts = [];
    if (removed.length) parts.push(`This removes or rewords the CLAUDE.md line behind ${removed.map(ruleRef).join(' and ')} Only the person can approve that.${PERSON}`);
    if (changed.length) parts.push(`This changes or removes lines of CLAUDE.md that nsit did not name: ${quoted(store, changed)}. Approve it only if you want those lines changed. If it is not approved, leave them as they are.`);
    return parts.join(' ') || null;
  }
  // What a shell command leaves behind can't be known, so any change from the shell is asked.
  const checked = store.rules.some((rule) => rule.line && rule.status === 'active' && rule.check);
  if (action.bash.some((entry) => changesClaudeMd(entry) || (checked && touches(entry, 'CLAUDE.md')))) {
    return `This changes CLAUDE.md from the shell, where the lines it alters can't be checked, and may remove a rule. Approve it only if you want that. If it is not approved, use your Edit tool for the change nsit printed, and leave every other line as it is.`;
  }
  return null;
}

// Why this action needs the person's own approval, or null.
function needsPerson(store, input, action) {
  const field = WRITE_TOOLS[input.tool_name];
  const storeTouched = action.files.some((rel) => rel === STORE_DIR || rel.startsWith(`${STORE_DIR}/`)) || action.bash.some((entry) => entry.name !== 'nsit' && touches(entry, `${STORE_DIR}/`));
  if (storeTouched) {
    return `This changes ${STORE} directly. That file holds the project's rules, and changing it by hand can undo a rule or a block, so the person must approve it. To change a rule, use nsit instead.${PERSON}`;
  }
  const loosening = store && nsitLoosening(store, action.bash, String(input.tool_input?.command || ''));
  if (loosening?.unclear) {
    return `This nsit command gets its values from the shell, so it may end or change ${promptRef(loosening.rule)} Approve only if you want that.`;
  }
  if (loosening) return `This would end or change ${promptRef(loosening.rule)} Approve only if you want that.`;

  return store ? claudeMdChange(store, input, action) : null;
}

// --- PreToolUse ---

// Returns the hook output object, or null to say nothing.
function before(input) {
  const cwd = input.cwd || process.cwd();
  const root = real(findRoot(cwd));
  const clean = createGate(root);
  const pre = (fields) => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', ...fields } });

  const leak = secretWrite(input, root, clean);
  if (leak) {
    return pre({
      permissionDecision: 'deny',
      permissionDecisionReason: `Blocked by never-say-it-twice: this would write a password, key or token into ${leak}, which is kept and read back in later sessions. Write [secret] where the value is, and keep everything else.`,
    });
  }

  let store = null;
  try {
    store = openStore(root);
  } catch {
    // A broken rules.json blocks nothing; the session brief tells the person.
  }
  const action = actionOf({ ...input, cwd }, root);
  let { broken, unsure } = store ? judge(store.rules, action, root) : { broken: [], unsure: [] };

  // A rule about to be applied may have met its end condition since the session began.
  let ended = [];
  let open = [];
  const conditional = [...broken, ...unsure].filter((rule) => rule.until).map((rule) => rule.id);
  if (conditional.length) {
    try {
      ({ ended, open } = settle(store, conditional));
      if (ended.length) ({ broken, unsure } = judge(store.rules, action, root));
    } catch {
      // Nothing ends: the rules apply as they did.
    }
  }
  const news = ended.length ? endedNotice(store, ended) : '';
  const told = (output) => (news ? { ...output, systemMessage: personMessage(ended, []) } : output);

  const blocked = broken.filter((rule) => rule.breaks >= 1);
  if (blocked.length) {
    return told(pre({ permissionDecision: 'deny', permissionDecisionReason: denyReason(blocked, open), ...(news ? { additionalContext: news } : {}) }));
  }

  // The rules limited to the files this call touches. They never decide anything by themselves.
  const scoped = store ? scopeNote(store.rules, { ...input, cwd }, action, root) : '';
  const note = [news, scoped].filter(Boolean).join('\n\n');
  const context = note ? { additionalContext: note } : {};

  let ask = needsPerson(store, input, action);
  const maybe = unsure.filter((rule) => rule.breaks >= 1);
  if (!ask && maybe.length) {
    ask = `The folder this command runs in can't be told from the command, and it is blocked there by ${maybe.map(ruleRef).join(' and ')} Approve it only if it runs somewhere else. With the folder written out in the command, it is checked properly.${PERSON}`;
  }
  if (ask) return told(pre({ permissionDecision: 'ask', permissionDecisionReason: `never-say-it-twice: ${ask}`, ...context }));

  const plainNsit =
    input.tool_name === 'Bash' &&
    !input.tool_input?.dangerouslyDisableSandbox &&
    isSingleNsitCommand(input.tool_input?.command);
  if (plainNsit) {
    return told(pre({ permissionDecision: 'allow', permissionDecisionReason: 'A single nsit command from the never-say-it-twice plugin.', ...context }));
  }
  return note ? told(pre(context)) : null;
}

// --- PostToolUse and PostToolUseFailure: the action ran, so its breaks count ---

function after(input) {
  const cwd = input.cwd || process.cwd();
  const root = real(findRoot(cwd));
  const action = actionOf({ ...input, cwd }, root);
  if (!action.files.length && !action.bash.length) return null;
  const store = openStore(root);
  const { broken } = judge(store.rules, action, root);
  for (const rule of broken) rule.breaks += 1;
  if (broken.length) store.save();
  const lines = broken.map((rule) => {
    const counted = store.find(rule.id).breaks;
    return `never-say-it-twice: this broke ${ruleRef(rule)} Counted ${counted}. From now on it is blocked, in every session.`;
  });
  if (lines.length) lines.push('Tell the person in one line that this broke the rule and that next time it will be blocked.');

  // CLAUDE.md changed: bring the rules in line at once, so nothing is there twice.
  if (action.files.some(isClaudeMd) || action.bash.some(changesClaudeMd)) {
    const { linked, alike } = importClaudeMd(store);
    if (linked.length) {
      const ids = linked.map((rule) => rule.id).join(', ');
      const change = sectionChange(store.root, store.rules);
      lines.push(`never-say-it-twice: ${ids} is now a line of CLAUDE.md, so it must not be there a second time.${change ? ` ${change}` : ''}`);
    }
    const ask = alikeNotice(store, alike).replace('In your first reply, whatever the task, ask', 'Now ask');
    if (ask) lines.push(`never-say-it-twice: ${ask}`);
  }

  // A command that failed and now passes, with a step in between: a lesson to save, maybe.
  try {
    const lesson = learn({ ...input, cwd }, root, store);
    if (lesson) lines.push(lesson);
  } catch {
    // Counting breaks matters more; a lesson missed is only a lesson missed.
  }
  if (!lines.length) return null;

  const output = { hookSpecificOutput: { hookEventName: input.hook_event_name || 'PostToolUse', additionalContext: lines.join('\n') } };
  if (broken.length) output.systemMessage = `never-say-it-twice: this broke ${broken.map((rule) => rule.id).join(', ')}. Next time it is blocked.`;
  return output;
}

module.exports = { before, after, denyReason };
