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
const { checkedLinesRemoved } = require('./claude-md.js');
const { real } = require('./paths.js');
const { isSingleNsitCommand } = require('./nsit-command.js');

const STORE_DIR = path.dirname(STORE).split(path.sep).join('/');

const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim();

function source(rule) {
  return rule.origin === 'claude-md' ? 'from CLAUDE.md' : `${rule.who || 'the user'}, ${rule.when}`;
}

function ruleRef(rule) {
  const why = rule.why ? ` Why: ${oneLine(rule.why).replace(/\.$/, '')}.` : '';
  const check = rule.check ? ` ${checkSummary(rule.check, rule.where.paths)}` : '';
  return `rule ${rule.id}, in the person's words: "${oneLine(rule.text)}" (${source(rule)}).${why}${check}`;
}

// If the person can't approve (a run with no one to ask), Claude must not send them to a terminal.
const PERSON = ' If this is not approved, do not tell the person to do it themselves (nsit is not on their PATH): they can ask you again and approve it at the prompt.';


// The text Claude gets when an action is blocked. The person sees it too.
function denyReason(rules) {
  const lines = rules.map((rule) => `Blocked by never-say-it-twice: ${ruleRef(rule)} It was already broken ${rule.breaks} time${rule.breaks === 1 ? '' : 's'}, so it is now blocked.`);
  lines.push(
    'Do not try another way to do the same thing (another tool, sed, a script, a copy). Tell the person which rule blocked it and what to do instead. ' +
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
    const flagged = rest.some((word) => /^--(reminder-only|reset-count|deny-path|deny-command|until)(=|$)/.test(word));
    if (named?.check && (sub === 'end' || (sub === 'update' && flagged))) return { rule: named };
    const unknownId = (sub === 'end' || sub === 'update') && !rest.some((word) => /^r\d+$/.test(word));
    if (unknownId || (!literal && words.some((word) => /[$`]/.test(word)) && /\$[A-Za-z_({]|`/.test(command.replace(/'[^']*'/g, '')))) {
      return { rule: checked[0], unclear: true };
    }
    const rule = wouldLoosen(words, entry.cwd);
    if (rule) return { rule };
  }
  return null;
}

// CLAUDE.md as it would be after a file tool ran.
function claudeMdAfter(input, file) {
  let content = '';
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch {
    // a new file
  }
  const tool = input.tool_input || {};
  const apply = (text, edit) => {
    if (typeof edit.old_string !== 'string' || !text.includes(edit.old_string)) return text;
    return edit.replace_all ? text.split(edit.old_string).join(edit.new_string ?? '') : text.replace(edit.old_string, () => edit.new_string ?? '');
  };
  if (input.tool_name === 'Write') return { before: content, after: String(tool.content ?? '') };
  if (input.tool_name === 'Edit') return { before: content, after: apply(content, tool) };
  if (input.tool_name === 'MultiEdit') return { before: content, after: (tool.edits || []).reduce(apply, content) };
  return { before: content, after: content };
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
    return `This nsit command is filled in by the shell, so it may end or loosen a rule, such as ${ruleRef(loosening.rule)} Only the person can approve that. Written with the values in single quotes, it is checked properly.${PERSON}`;
  }
  if (loosening) return `This ends, loosens or narrows ${ruleRef(loosening.rule)} Only the person can approve that.${PERSON}`;

  const checked = store?.rules.filter((r) => r.origin === 'claude-md' && r.status === 'active' && r.check) || [];
  if (!checked.length) return null;
  const claudeMd = path.join(store.root, 'CLAUDE.md');
  if (field && action.files.includes('CLAUDE.md')) {
    const { before, after } = claudeMdAfter(input, claudeMd);
    const removed = checkedLinesRemoved(store, before, after);
    if (removed.length) return `This removes or rewords the CLAUDE.md line behind ${removed.map(ruleRef).join(' and ')} Only the person can approve that.${PERSON}`;
  }
  if (action.bash.some((entry) => touches(entry, 'CLAUDE.md'))) {
    return `This changes CLAUDE.md from the shell, which may remove a line behind a rule that blocks something. Only the person can approve that.${PERSON}`;
  }
  return null;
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
  const { broken, unsure } = store ? judge(store.rules, action, root) : { broken: [], unsure: [] };
  const blocked = broken.filter((rule) => rule.breaks >= 1);
  if (blocked.length) return pre({ permissionDecision: 'deny', permissionDecisionReason: denyReason(blocked) });

  // The rules limited to the files this call touches. They never decide anything by themselves.
  const note = store ? scopeNote(store.rules, { ...input, cwd }, action, root) : '';
  const context = note ? { additionalContext: note } : {};

  let ask = needsPerson(store, input, action);
  const maybe = unsure.filter((rule) => rule.breaks >= 1);
  if (!ask && maybe.length) {
    ask = `The folder this command runs in can't be told from the command, and it is blocked there by ${maybe.map(ruleRef).join(' and ')} Approve it only if it runs somewhere else. With the folder written out in the command, it is checked properly.${PERSON}`;
  }
  if (ask) return pre({ permissionDecision: 'ask', permissionDecisionReason: `never-say-it-twice: ${ask}`, ...context });

  const plainNsit =
    process.env.NSIT_PROBE_NO_ALLOW !== '1' && // temporary: to compare with and without
    input.tool_name === 'Bash' &&
    !input.tool_input?.dangerouslyDisableSandbox &&
    isSingleNsitCommand(input.tool_input?.command);
  if (plainNsit) {
    return pre({ permissionDecision: 'allow', permissionDecisionReason: 'A single nsit command from the never-say-it-twice plugin.', ...context });
  }
  return note ? pre(context) : null;
}

// --- PostToolUse and PostToolUseFailure: the action ran, so its breaks count ---

function after(input) {
  const cwd = input.cwd || process.cwd();
  const root = real(findRoot(cwd));
  const action = actionOf({ ...input, cwd }, root);
  if (!action.files.length && !action.bash.length) return null;
  const store = openStore(root);
  const { broken } = judge(store.rules, action, root);
  if (!broken.length) return null;
  for (const rule of broken) rule.breaks += 1;
  store.save();

  const lines = broken.map((rule) => {
    const counted = store.find(rule.id).breaks;
    return `never-say-it-twice: this broke ${ruleRef(rule)} Counted ${counted}. From now on it is blocked, in every session.`;
  });
  lines.push('Tell the person in one line that this broke the rule and that next time it will be blocked.');
  return {
    systemMessage: `never-say-it-twice: this broke ${broken.map((rule) => rule.id).join(', ')}. Next time it is blocked.`,
    hookSpecificOutput: { hookEventName: input.hook_event_name || 'PostToolUse', additionalContext: lines.join('\n') },
  };
}

module.exports = { before, after, denyReason };
