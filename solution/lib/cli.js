// The nsit commands. Messages never repeat raw input: only what has passed the secret gate.
const { MARK } = require('./secrets.js');
const { ORIGINS, UNTIL_TYPES, openStore, cleanRule, saysSomething, gitUser, today } = require('./store.js');
const { isSameRule, isRelated, sameSentence } = require('./similar.js');
const { itemAt, relatedItems, planReplacement, replacementEdit, sameAs } = require('./link.js');
const { sectionChange } = require('./section.js');
const { KEEP_CODE } = require('./brief.js');
const { commandProblem, pathProblem, checkSummary } = require('./checks.js');
const { baseline, describeUntil, validBranch, branchName, spotUntil } = require('./until.js');
const { staleRefs } = require('./stale.js');
const { items, lineHash, readClaudeMd } = require('./claude-md.js');
const { relative } = require('./paths.js');
const { resolveWho } = require('./who.js');

const HELP = `nsit: the rules agreed in this project

  nsit add '<one short sentence>' [options]
  nsit update <id> [--text '<sentence>'] [options]
  nsit end <id> [--reason '<why it ended>']
  nsit list [--all]

Options (repeat the ones marked +):
  --why '<reason>'        --who '<person who decided or said it>'
  --origin said|failure|claude-md   failure: a lesson from a command that failed. It is
                          reminder only, and holds no error output
  --path '<glob>' +       only applies to these files
  --keyword '<word>' +    brought up when a prompt has this word
  --deny-path '<glob>' +  these files must not be written
  --deny-command '<regex>'  this Bash command must not run. It matches from the start of
                          each command, and only the forbidden ones: '^npm (i|install|add)\\b'
  --instead '<command>' + a command to run instead (never blocked), one per --instead.
                          Not a sentence: with no such command, leave it out
  --reminder-only         (update) drop the check: never counted or blocked again
  --reset-count           (update) back to 0 breaks: the next one is a warning again
  --everywhere            (update) drop the paths and keywords: it applies everywhere
  --replaces-line <n>     line n of CLAUDE.md is outdated by this rule: prints the edit to make
  --same-as-line <n>      line n of CLAUDE.md already says this rule: it is not written twice
  --until branch-merged:<branch> | file-exists:<path> | file-gone:<path> | date:YYYY-MM-DD
                          (a date holds through that day). Already met when saved: never
                          ended by itself
  --reopen                (update) bring back an ended rule, without its end condition
  --keep-ref '<path>' +   (update) a path the rule names is gone on purpose: don't raise it
  --ref '<path>' +        a path the rule names
  --new                   save even though a similar rule exists

A rule with a check: the first break goes through and is counted, later ones are blocked.
With --path, its --deny-command is blocked only for commands run in those paths or naming them.
Ending, loosening or narrowing such a rule asks the person first.

Put values in single quotes. Never include a password, key or token.`;

const FLAGS = {
  '--why': 'why',
  '--who': 'who',
  '--origin': 'origin',
  '--text': 'text',
  '--reason': 'reason',
  '--until': 'until',
  '--deny-command': 'denyCommand',
  '--path': 'paths',
  '--keyword': 'keywords',
  '--deny-path': 'denyPaths',
  '--instead': 'instead',
  '--ref': 'refs',
  '--keep-ref': 'kept',
  '--replaces-line': 'replacesLine',
  '--same-as-line': 'sameAsLine',
};
const REPEATED = ['paths', 'keywords', 'denyPaths', 'instead', 'refs', 'kept'];
const SWITCHES = { '--new': 'asNew', '--all': 'all', '--reminder-only': 'reminderOnly', '--reset-count': 'resetCount', '--everywhere': 'everywhere', '--reopen': 'reopen' };

class Refused extends Error {}

function parse(args) {
  const options = {};
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('--')) {
      rest.push(arg);
      continue;
    }
    const equals = arg.indexOf('=');
    const flag = equals === -1 ? arg : arg.slice(0, equals);
    if (SWITCHES[flag]) {
      options[SWITCHES[flag]] = true;
      continue;
    }
    const name = FLAGS[flag];
    if (!name) throw new Refused('Unknown option. Run `nsit help`.');
    const value = equals === -1 ? args[++i] : arg.slice(equals + 1);
    if (value === undefined) throw new Refused(`${flag} needs a value.`);
    if (REPEATED.includes(name)) (options[name] ||= []).push(value);
    else options[name] = value;
  }
  return { options, rest };
}

function parseUntil(value) {
  const colon = value.indexOf(':');
  const type = value.slice(0, colon);
  const target = value.slice(colon + 1).trim();
  const realDate = () => /^\d{4}-\d{2}-\d{2}$/.test(target) && !Number.isNaN(Date.parse(target)) && new Date(target).toISOString().startsWith(target);
  if (!UNTIL_TYPES.includes(type) || !target || (type === 'date' && !realDate())) {
    throw new Refused(`--until is ${UNTIL_TYPES.join(', ')}, then a colon and the branch, path or date.`);
  }
  if (type === 'branch-merged' && !validBranch(branchName(target))) throw new Refused('Not saved: that is not a branch name.');
  return { type, value: target };
}

// Paths in backticks, such as `src/generated/` or `money.js`.
const FILE = /\.(js|mjs|cjs|ts|jsx|tsx|json|md|py|go|rs|rb|java|sql|ya?ml|toml|sh|css|html)$/;

function pathsIn(text) {
  const ticked = [...text.matchAll(/`([^`\s]+)`/g)].map((match) => match[1]);
  // A path written without backticks counts too when it has a folder in it ("Route handlers
  // belong in src/expenses.js."), so a rename can be noticed. A URL is not one; a route or a word
  // pair like and/or is left out later, when stale paths are looked for.
  const bare = text
    .replace(/`[^`]*`/g, ' ')
    .split(/\s+/)
    .map((word) => word.replace(/^[("'[]+/, '').replace(/[.,;:!?)"'\]]+$/, ''))
    .filter((word) => word.includes('/') && !word.includes('://') && /^[\w.][\w./-]*$/.test(word) && !/^\.+\/?$/.test(word))
    .filter((word) => word.endsWith('/') || FILE.test(word)); // not and/or, pnpm/npm
  return [...new Set([...ticked.filter((value) => value.includes('/') || FILE.test(value)), ...bare])];
}

// --instead is a command to run instead, shown as "The right way, never blocked: `…`". A sentence
// ("Leave src/reports/ unchanged.", "follow the .editorconfig settings") reads as a broken
// command there, so it is left out. "Run `npm run codegen`." keeps the command, and
// "pnpm install / pnpm add" becomes two.
const PROSE = new Set(['the', 'an', 'not', 'until', 'unless', 'instead', 'unchanged', 'should', 'must', 'never', 'always', 'manually', 'follow', 'leave', 'keep', 'avoid', "don't"]);

function insteadCommands(values) {
  const kept = [];
  const dropped = [];
  for (const value of values) {
    const ticked = [...value.matchAll(/`([^`]+)`/g)].map((match) => match[1].trim());
    const parts = ticked.length
      ? ticked
      : value
          .trim()
          .replace(/^(?:run|use)\s+(?=\S)/i, '')
          .replace(/(\S)\.$/, '$1')
          .split(/\s+(?:\/|or)\s+/);
    for (const part of parts.map((each) => each.trim()).filter(Boolean)) {
      const words = part.replace(/(["'])(?:(?!\1).)*\1/g, ' ').toLowerCase().split(/\s+/);
      const sentence = /^\p{Lu}\p{Ll}+\s/u.test(part) || words.some((word) => PROSE.has(word));
      (sentence ? dropped : kept).push(part);
    }
  }
  return { kept, dropped };
}

// Keeps only commands in --instead, and says what was left out.
function onlyCommands(options, say) {
  if (!options.instead) return;
  const { kept, dropped } = insteadCommands(options.instead);
  for (const text of dropped) {
    say(`--instead '${text}' was left out: it is not a command. --instead is only for a command to run instead, such as 'npm run codegen'; with no such command, give no --instead.`);
  }
  if (kept.length) options.instead = [...new Set(kept)];
  else delete options.instead;
}

// The fields the options name. Anything not named is left out.
function fieldsFrom(options) {
  const fields = {};
  for (const name of ['text', 'why', 'who']) if (options[name] !== undefined) fields[name] = options[name];
  if (options.origin !== undefined) {
    if (!ORIGINS.includes(options.origin)) throw new Refused(`--origin is one of ${ORIGINS.join(', ')}.`);
    fields.origin = options.origin;
  }
  if (options.until !== undefined) fields.until = parseUntil(options.until);
  if (options.paths || options.keywords) fields.where = { paths: options.paths, keywords: options.keywords };
  if (options.denyPaths || options.denyCommand !== undefined || options.instead) {
    fields.check = { paths: options.denyPaths, command: options.denyCommand, instead: options.instead };
  }
  if (options.refs) fields.refs = options.refs;
  return fields;
}

// A check must be as narrow as its rule.
function guard(fields, text, current) {
  if (!fields.check) return;
  const instead = fields.check.instead || current?.instead || [];
  for (const glob of fields.check.paths || []) {
    const problem = pathProblem(glob);
    if (problem) throw new Refused(`Not saved: --deny-path '${glob}' is too broad: ${problem}. Name only the files the rule forbids.`);
  }
  if (fields.check.command !== undefined) {
    const problem = commandProblem(fields.check.command, text, instead);
    if (problem) {
      throw new Refused(`Not saved: the --deny-command is too broad: ${problem}. It is matched from the start of each command; make it match only what the rule forbids, e.g. '^npm (i|install|add)\\b' for "use pnpm, not npm".`);
    }
  }
}

// A lesson learned from a failure is reminder only, and holds no error output.
const ERROR_OUTPUT = [
  [/\bE(NOENT|ACCES|PERM|EXIST|ISDIR|NOTDIR|NOTEMPTY|ADDRINUSE|CONNREFUSED|CONNRESET|TIMEDOUT|NOTFOUND|LIFECYCLE|RESOLVE)\b|\bERR_[A-Z_]{3,}\b/, 'an error code'],
  [/\b\w*(Error|Exception):/, 'an error message'],
  [/\bat \S.*:\d+:\d+\b|Traceback \(most recent/, 'a stack trace'],
  [/(^|[\s'"`(=])(\/Users\/|\/home\/|\/private\/|\/tmp\/|\/var\/folders\/|[A-Za-z]:\\)|file:\/\//, 'a path from this machine'],
];

function lessonCheck(origin, check, texts) {
  if (origin !== 'failure') return;
  if (check) throw new Refused('Not saved: a lesson learned from a failure is reminder only. Give no --deny-command, --deny-path or --instead with --origin failure.');
  for (const text of texts.filter((value) => typeof value === 'string')) {
    if (/\n/.test(text.trim()) || text.length > 240) throw new Refused('Not saved: a lesson is one short line, with the command and the step. Leave out the error output.');
    const found = ERROR_OUTPUT.find(([sign]) => sign.test(text));
    if (found) throw new Refused(`Not saved: it holds ${found[1]}. A lesson says only which command to run and when, in your own words, with no error output.`);
  }
}

function merge(rule, fields) {
  const kept = (part) => Object.fromEntries(Object.entries(part || {}).filter(([, value]) => value !== undefined));
  // The same end condition again keeps what was seen of it. Another one starts afresh.
  if (fields.until && (fields.until.type !== rule.until?.type || fields.until.value !== rule.until?.value)) delete rule.untilSeen;
  // A reworded rule no longer names the paths its old words did.
  const reworded = fields.text !== undefined;
  const old = reworded ? rule.refs.filter((ref) => !rule.text.includes(ref) || fields.text.includes(ref)) : rule.refs;
  Object.assign(rule, fields, {
    where: { ...rule.where, ...kept(fields.where) },
    check: fields.check === null ? null : fields.check ? { ...(rule.check || {}), ...kept(fields.check) } : rule.check,
    refs: [...new Set([...old, ...(fields.refs || []), ...pathsIn(fields.text || '')])],
  });
}

// A first look at a new end condition. Returns what to tell Claude about it, or ''.
function startUntil(store, rule) {
  if (!rule.until || rule.untilSeen) return '';
  const now = baseline(store.root, rule);
  const what = describeUntil(rule.until);
  if (rule.untilSeen.state === 'met') {
    return `ALREADY MET: "${what}" is true right now (${now.why}), so ${rule.id} is never ended by itself: it applies until it is ended. Tell the person, and check the name or date with them. If it really is over: nsit end ${rule.id}`;
  }
  if (now.met === 'unknown') return `Note for the person: it can't be told yet whether "${what}" is met (${now.why}). ${rule.id} applies until it can.`;
  return `ENDS BY ITSELF: ${rule.id} holds ${what}, then it ends by itself. The plugin checks this from git and the files at every session start and before each action the rule covers, and says so when it ends. Tell the person this: they need to do nothing more.`;
}

function describe(rule) {
  const lines = [`${rule.id}  ${rule.text}`];
  if (rule.why) lines.push(`    why: ${rule.why}`);
  lines.push(rule.origin === 'claude-md' ? `    from: CLAUDE.md${rule.who ? `, written by ${rule.who} on ${rule.when}` : ''}` : `    from: ${rule.who || 'the user'}, ${rule.when}, ${rule.origin}`);
  const where = [...rule.where.paths, ...rule.where.keywords];
  if (where.length) lines.push(`    applies to: ${where.join(', ')}`);
  if (rule.until) {
    lines.push(rule.untilSeen?.state === 'met'
      ? `    ${describeUntil(rule.until)} (already met when saved: never ended by itself)`
      : `    ends by itself: ${describeUntil(rule.until)}`);
  }
  if (rule.check) {
    const state = rule.breaks ? `broken ${rule.breaks} time${rule.breaks === 1 ? '' : 's'}: blocked from now on` : 'not broken yet, so NOT blocked yet: the first break goes through with a warning, and only later ones are blocked';
    lines.push(`    check: ${checkSummary(rule.check, rule.where.paths)} (${state})`);
  } else {
    lines.push('    reminder only');
  }
  if (rule.replaces) lines.push(`    to replace the CLAUDE.md line: ${rule.replaces.text}`);
  else if (rule.line) lines.push('    is a line of CLAUDE.md');
  if (rule.status !== 'active') lines.push(`    ${rule.status}${rule.ended ? ` on ${rule.ended.when}: ${rule.ended.reason}` : ''}`);
  return lines.join('\n');
}

// A rule that is only reworded is asked for a check only if its words forbid something.
function notes(store, rule, say, command = 'add') {
  if (JSON.stringify(rule).includes(MARK)) say(`A secret was hidden as ${MARK}. Don't store it anywhere else either.`);
  const sign = command === 'add' ? /`|\/|\b(never|not|don't|no)\b/i : /\b(never|not|don't|no)\b/i;
  if (!rule.check && sign.test(rule.text)) {
    say(`It has no check, so it is reminder only and never blocked. If it forbids running a command or writing files, add a check now: nsit update ${rule.id} --deny-command '^<forbidden command>\\b' or --deny-path '<glob>', and --instead '<command to run instead>' if there is one`);
  }
  if (rule.check && !rule.breaks) say(`When you tell the person, don't say it is blocked: ${rule.id} is not blocked yet. The first break goes through with a warning, and it is blocked after that.`);
  // The keep-code sentence comes last, except that text to copy into CLAUDE.md stays after it.
  const copy = [];
  claudeMdNotes(store, rule, say, (text) => copy.push(text));
  say(KEEP_CODE);
  copy.forEach((text) => say(text));
}

// What to do in CLAUDE.md so that the rule is there once at most.
function claudeMdNotes(store, rule, say, copy) {
  if (rule.replaces) {
    const edit = replacementEdit(store, rule);
    if (edit) copy(edit);
    section(store, copy);
    return;
  }
  const related = rule.line ? [] : relatedItems(store, rule);
  if (!related.length) {
    section(store, copy);
    return;
  }
  const same = related.find((item) => sameSentence(rule, item.text));
  if (same) {
    say(`CLAUDE.md line ${same.number} already says this. So that it is not written twice, run: nsit update ${rule.id} --same-as-line ${same.number}`);
    return;
  }
  say('CLAUDE.md lines that may be about the same thing:');
  for (const item of related) say(`  line ${item.number}: ${store.clean(item.text)}`);
  say(`Do exactly one of these. Sharing a word is not enough to count as the same thing.
A) ${rule.id} makes one of those lines outdated or contradicts it: nsit update ${rule.id} --replaces-line <number> (it prints the exact edit). Don't edit that line before.
B) One of them already says what ${rule.id} says: nsit update ${rule.id} --same-as-line <number>
C) Neither: leave those lines exactly as they are.`);
  const change = sectionChange(store.root, store.rules);
  if (change) copy(`Then, only in case C: ${change}`);
}

// --replaces-line and --same-as-line: the CLAUDE.md item named, checked before anything is saved.
function namedLine(store, options) {
  if (options.replacesLine !== undefined && options.sameAsLine !== undefined) throw new Refused('Give --replaces-line or --same-as-line, not both.');
  const value = options.replacesLine ?? options.sameAsLine;
  if (value === undefined) return null;
  const item = /^\d+$/.test(value) ? itemAt(store, Number(value)) : null;
  if (!item) throw new Refused('Not saved: that line of CLAUDE.md holds no rule (outside the never-say-it-twice section). Give the number of the line itself.');
  return { item, replace: options.replacesLine !== undefined };
}

function placeRule(store, rule, named) {
  if (rule.line && rule.line !== named.item.line) throw new Refused(`Not saved: ${rule.id} already is another line of CLAUDE.md.`);
  if (!named.replace) {
    sameAs(store, rule, named.item);
    return;
  }
  if (rule.line === named.item.line) throw new Refused(`Not saved: ${rule.id} is that line. To reword it: nsit update ${rule.id} --text '<sentence>'.`);
  if (!planReplacement(store, rule, named.item.line)) throw new Refused('Not saved: that line already reads as the rule would. Use --same-as-line.');
}

function section(store, say) {
  const change = sectionChange(store.root, store.rules);
  if (change) say(change);
}

// --who as it is saved: "me" becomes the git user. A name the sentence only says to go to
// ("ask Ana") is dropped in nsit add only: `nsit update --who` is a correction, taken as given.
function whoFields(store, fields, sentences) {
  if (fields.who === undefined) return [];
  const { who, dropped } = resolveWho(fields.who, () => gitUser(store.root), sentences);
  if (who) fields.who = who;
  else delete fields.who;
  return dropped;
}

// Said when --until was missing and the sentence gave the end condition.
const untilRead = (rule, spotted) =>
  `No --until was given, so ${rule.id} applies ${describeUntil(spotted)}, as its sentence says. If that is not what was meant: nsit update ${rule.id} --until '<type>:<value>'.`;

function add(store, options, rest, say) {
  if (rest.length !== 1) throw new Refused('Give the rule as one quoted sentence: nsit add \'<sentence>\'.');
  if (options.everywhere) throw new Refused('--everywhere is for a rule that exists: nsit update <id> --everywhere.');
  if (options.reopen || options.kept) throw new Refused('--reopen and --keep-ref are for a rule that exists: nsit update <id> ...');
  onlyCommands(options, say);
  const fields = fieldsFrom({ ...options, text: rest[0] });
  // The sentence says when it ends ("until branch redesign is merged") but no --until was given:
  // the same narrow wordings as in a CLAUDE.md line give it, so the rule still ends by itself.
  let spotted = null;
  if (!fields.until) {
    spotted = spotUntil(rest[0]);
    if (spotted?.type === 'branch-merged' && !validBranch(branchName(spotted.value))) spotted = null;
    if (spotted) fields.until = spotted;
  }
  const refs = [...new Set([...(fields.refs || []), ...pathsIn(rest[0])])];
  guard(fields, rest[0]);
  const mentioned = whoFields(store, fields, `${rest[0]}\n${fields.why || ''}`);
  const sayWho = (rule) => {
    for (const given of mentioned) {
      const name = store.clean(given);
      say(`--who '${name}' was left out: the sentence only says to go to them. This rule is from ${rule.who || 'the user'}. If ${name} did decide or say it: nsit update ${rule.id} --who '${name}'`);
    }
  };
  const candidate = cleanRule({ ...fields, refs }, store.clean);
  if (!saysSomething(candidate.text)) throw new Refused('Not saved: nothing is left to remember once the secret is hidden.');

  // Lines imported from CLAUDE.md are not compared here: claudeMdNotes shows them, to be replaced in place.
  const current = store.rules.filter((rule) => rule.status !== 'ended' && rule.origin !== 'claude-md');
  const named = namedLine(store, options);
  const same = current.find((rule) => isSameRule(rule, candidate));
  // A lesson that repeats a rule with a check joins it, and the check stays.
  if (same?.check && fields.origin === 'failure' && !fields.check) delete fields.origin;
  lessonCheck(fields.origin ?? same?.origin, fields.check || same?.check, [rest[0], fields.why]);
  if (same) {
    delete fields.text; // keep the wording that is already there
    merge(same, fields);
    same.status = 'active';
    if (named) placeRule(store, same, named);
    const about = startUntil(store, same);
    store.save();
    const updated = store.find(same.id);
    say(`Already known, so ${updated.id} was updated and nothing added.\n${describe(updated)}`);
    sayWho(updated);
    if (spotted) say(untilRead(updated, spotted));
    if (about) say(about);
    notes(store, updated, say);
    return;
  }

  const related = options.asNew || named ? [] : current.filter((rule) => isRelated(rule, candidate));
  if (related.length) {
    say('NOT SAVED yet: a similar rule exists.');
    for (const rule of related.slice(0, 3)) say(describe(rule));
    const id = related[0].id;
    say(`If yours says the same, do nothing, or add what is new with: nsit update ${id} ...`);
    say(`If yours replaces it: nsit update ${id} --text '<sentence>' ...`);
    say('If it is a different rule: run the same nsit add again with --new.');
    return;
  }

  const rule = store.add({ ...fields, refs, who: fields.who || gitUser(store.root), when: today() });
  if (named) placeRule(store, rule, named);
  const about = startUntil(store, rule);
  store.save();
  const saved = store.find(rule.id);
  say(`Saved.\n${describe(saved)}`);
  sayWho(saved);
  if (spotted) say(untilRead(saved, spotted));
  if (about) say(about);
  notes(store, saved, say);
}

function update(store, options, rest, say) {
  const rule = store.find(rest[0]);
  if (!rule || rest.length !== 1) throw new Refused('Give the id of one rule: nsit update <id> ... (see nsit list).');
  onlyCommands(options, say);
  const fields = fieldsFrom(options);
  whoFields(store, fields);
  guard(fields, fields.text ?? rule.text, rule.check);
  if (options.reminderOnly) {
    if (fields.check) throw new Refused('--reminder-only drops the check: give no --deny-path, --deny-command or --instead with it.');
    fields.check = null;
  }
  lessonCheck(fields.origin ?? rule.origin, fields.check === null ? null : fields.check || rule.check, [fields.text, fields.why]);
  if (options.resetCount) fields.breaks = 0;
  if (options.everywhere) {
    if (fields.where) throw new Refused('--everywhere drops the scope: give no --path or --keyword with it.');
    fields.where = { paths: [], keywords: [] };
  }
  if (fields.text !== undefined && !saysSomething(store.clean(fields.text))) {
    throw new Refused('Not saved: nothing is left to remember once the secret is hidden.');
  }
  const named = namedLine(store, options);
  const reworded = fields.text !== undefined && store.clean(fields.text.trim()) !== rule.text;
  if (options.reopen) {
    if (fields.until) throw new Refused('--reopen drops the old end condition: set a new one afterwards.');
    reopen(store, rule);
  }
  if (options.kept) rule.kept = [...new Set([...(rule.kept || []), ...options.kept])];
  merge(rule, fields);
  if (named) placeRule(store, rule, named);
  else if (reworded && (rule.replaces || rule.line)) {
    // The rule is a line of CLAUDE.md, or is about to be: that line has to change with it.
    // A line of the person's own becomes a saved rule. Who said it goes into the new line, so it
    // is filled in before the line is worked out: the guard looks for exactly that line.
    const { origin, who } = rule;
    if (origin === 'claude-md') Object.assign(rule, { origin: 'said', who: rule.who || gitUser(store.root) });
    if (!planReplacement(store, rule, rule.replaces?.line || rule.line)) Object.assign(rule, { origin, who });
  }
  const about = startUntil(store, rule);
  store.save();
  const updated = store.find(rule.id);
  say(`Updated.\n${describe(updated)}`);
  if (about) say(about);
  // Keeping a missing path changes nothing else, so there is nothing more to do.
  if (options.kept && Object.keys(options).length === 1) return;
  notes(store, updated, say, 'update');
}

function reopen(store, rule) {
  rule.status = 'active';
  delete rule.ended;
  rule.until = null;
  delete rule.untilSeen;
  if (!rule.line) return;
  const there = items(readClaudeMd(store.root) || '').some((item) => lineHash(item.text, store.clean) === rule.line);
  if (there) return;
  // Its CLAUDE.md line is gone: it is a saved rule now.
  delete rule.line;
  if (rule.origin === 'claude-md') {
    rule.origin = 'said';
    rule.who ||= gitUser(store.root);
  }
}

function end(store, options, rest, say) {
  const rule = store.find(rest[0]);
  if (!rule || rest.length !== 1) throw new Refused('Give the id of one rule: nsit end <id> (see nsit list).');
  rule.status = 'ended';
  rule.ended = { when: today(), reason: options.reason || 'ended by hand' };
  delete rule.replaces;
  store.save();
  say(`Ended.\n${describe(store.find(rule.id))}`);
  section(store, say);
}

function list(store, options, rest, say) {
  const rules = store.rules.filter((rule) => options.all || rule.status !== 'ended');
  if (!rules.length) say('No rules saved.');
  const stale = staleRefs(store);
  for (const rule of rules) {
    const missing = stale.filter((one) => one.rule.id === rule.id).map((one) => `\`${one.ref}\``);
    say(describe(rule) + (missing.length ? `\n    stale: ${missing.join(', ')} not found` : ''));
  }
}

const COMMANDS = { add, update, end, list };

// Would `after` stop the checked rule `before` from blocking something it blocks now?
function weakened(before, after) {
  const lost = (old, now) => old.some((item) => !now.includes(item));
  if (!after || after.status === 'ended' || !after.check) return true;
  if (after.status !== before.status && after.status !== 'active') return true;
  if (after.breaks < before.breaks || after.origin !== before.origin) return true;
  // Rewording a rule that has a check, such as turning "use pnpm" into "use npm", would leave the
  // old check on a rule that now says the opposite. Only a changed backticked path is allowed:
  // that is how a stale path is mended.
  const bare = (text) => String(text).replace(/`[^`]*`/g, '`_`').replace(/\s+/g, ' ').trim();
  if (bare(before.text) !== bare(after.text)) return true;
  if (after.until && JSON.stringify(after.until) !== JSON.stringify(before.until)) return true;
  if (lost(before.check.paths, after.check.paths) || lost(after.check.instead, before.check.instead)) return true;
  if (!before.check.command) return false;
  if (after.check.command !== before.check.command) return true;
  // A path scope narrows a command check: adding one, or dropping one of its paths.
  const [old, now] = [before.where.paths, after.where.paths];
  return now.length > 0 && (!old.length || lost(old, now));
}

// Runs one nsit command without writing anything, and returns the first rule with a check that it
// would end, loosen or narrow, or null.
function wouldLoosen(args, cwd) {
  const [name, ...others] = args;
  if (!['add', 'update', 'end'].includes(name)) return null;
  try {
    const { options, rest } = parse(others);
    const store = openStore(cwd, { dryRun: true });
    const checked = structuredClone(store.rules.filter((rule) => rule.check && rule.status !== 'ended'));
    COMMANDS[name](store, options, rest, () => {});
    return checked.find((rule) => weakened(rule, store.find(rule.id))) || null;
  } catch (error) {
    if (error instanceof Refused) return null; // nsit would change nothing either
    throw error;
  }
}

// Returns the exit code. `say` and `complain` take one string each.
function run(args, cwd, say, complain) {
  const [name, ...others] = args;
  if (!name || name === 'help' || name === '--help') {
    say(HELP);
    return 0;
  }
  try {
    if (!Object.hasOwn(COMMANDS, name)) throw new Refused('Unknown command. Run `nsit help`.');
    const { options, rest } = parse(others);
    const store = openStore(cwd);
    if (store.hidden) complain('Warning: rules.json holds something that looks like a secret. It is hidden here and removed at the next save.');
    COMMANDS[name](store, options, rest, say);
    return 0;
  } catch (error) {
    complain(error instanceof Refused || /rules\.json/.test(error.message) ? error.message : `nsit failed (${error.code || error.name}).`);
    return 1;
  }
}

module.exports = { run, wouldLoosen };
