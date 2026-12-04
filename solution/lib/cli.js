// The nsit commands. Messages never repeat raw input: only what has passed the secret gate.
const { MARK } = require('./secrets.js');
const { ORIGINS, UNTIL_TYPES, openStore, cleanRule, saysSomething, gitUser, today } = require('./store.js');
const { isSameRule, isRelated, relatedLines } = require('./similar.js');
const { sectionChange } = require('./section.js');

const HELP = `nsit: the rules agreed in this project

  nsit add '<one short sentence>' [options]
  nsit update <id> [--text '<sentence>'] [options]
  nsit end <id> [--reason '<why it ended>']
  nsit list [--all]

Options (repeat the ones marked +):
  --why '<reason>'        --who '<person named in the remark>'
  --origin said|failure|claude-md
  --path '<glob>' +       only applies to these files
  --keyword '<word>' +    brought up when a prompt has this word
  --deny-path '<glob>' +  these files must not be written (recorded; nothing is blocked yet)
  --deny-command '<regex>'  this Bash command must not run (recorded; nothing is blocked yet)
  --instead '<command>' + what to run instead
  --until branch-merged:<branch> | file-exists:<path> | file-gone:<path> | date:YYYY-MM-DD
  --ref '<path>' +        a path the rule names
  --new                   save even though a similar rule exists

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
};
const REPEATED = ['paths', 'keywords', 'denyPaths', 'instead', 'refs'];
const SWITCHES = { '--new': 'asNew', '--all': 'all' };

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
  if (!UNTIL_TYPES.includes(type) || !target || (type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(target))) {
    throw new Refused(`--until is ${UNTIL_TYPES.join(', ')}, then a colon and the branch, path or date.`);
  }
  return { type, value: target };
}

// Paths in backticks, such as `src/generated/` or `money.js`.
function pathsIn(text) {
  return [...text.matchAll(/`([^`\s]+)`/g)]
    .map((match) => match[1])
    .filter((value) => /\/|\.(js|ts|jsx|tsx|json|md|py|go|rs|rb|java|sql|ya?ml|toml|sh|css|html)$/.test(value));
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
  if (options.denyCommand !== undefined) {
    try {
      new RegExp(options.denyCommand);
    } catch {
      throw new Refused('--deny-command is not a valid regular expression.');
    }
  }
  if (options.paths || options.keywords) fields.where = { paths: options.paths, keywords: options.keywords };
  if (options.denyPaths || options.denyCommand !== undefined || options.instead) {
    fields.check = { paths: options.denyPaths, command: options.denyCommand, instead: options.instead };
  }
  if (options.refs) fields.refs = options.refs;
  return fields;
}

function merge(rule, fields) {
  const kept = (part) => Object.fromEntries(Object.entries(part || {}).filter(([, value]) => value !== undefined));
  Object.assign(rule, fields, {
    where: { ...rule.where, ...kept(fields.where) },
    check: fields.check ? { ...(rule.check || {}), ...kept(fields.check) } : rule.check,
    refs: [...new Set([...rule.refs, ...(fields.refs || []), ...pathsIn(fields.text || '')])],
  });
}

function describe(rule) {
  const lines = [`${rule.id}  ${rule.text}`];
  if (rule.why) lines.push(`    why: ${rule.why}`);
  lines.push(`    from: ${rule.who || 'the user'}, ${rule.when}, ${rule.origin}`);
  const where = [...rule.where.paths, ...rule.where.keywords];
  if (where.length) lines.push(`    applies to: ${where.join(', ')}`);
  if (rule.until) lines.push(`    until: ${rule.until.type} ${rule.until.value}`);
  if (rule.check) {
    const denied = [...rule.check.paths, rule.check.command && `command /${rule.check.command}/`].filter(Boolean);
    const instead = rule.check.instead.length ? `; instead: ${rule.check.instead.join(', ')}` : '';
    lines.push(`    forbids: ${denied.join(', ')}${instead} (recorded only: nothing is blocked yet)`);
  } else {
    lines.push('    reminder only');
  }
  if (rule.status !== 'active') lines.push(`    ${rule.status}${rule.ended ? ` on ${rule.ended.when}: ${rule.ended.reason}` : ''}`);
  return lines.join('\n');
}

function notes(store, rule, say) {
  if (JSON.stringify(rule).includes(MARK)) say(`A secret was hidden as ${MARK}. Don't store it anywhere else either.`);
  if (!rule.check && /`|\/|\b(never|not|don't)\b/i.test(rule.text)) {
    say(`It has no check, so it is reminder only. If it forbids a path or command, run: nsit update ${rule.id} --deny-path '<glob>' or --deny-command '<regex>'`);
  }
  const lines = relatedLines(store.root, rule);
  if (lines.length) {
    say('CLAUDE.md lines that may be about the same thing:');
    for (const line of lines) say(`  line ${line.number}: ${store.clean(line.text)}`);
    say('If one is now wrong or says the same, replace it with your Edit tool. Do not add a second line.');
  }
  section(store, say);
}

function section(store, say) {
  const change = sectionChange(store.root, store.rules);
  if (change) say(change);
}

function add(store, options, rest, say) {
  if (rest.length !== 1) throw new Refused('Give the rule as one quoted sentence: nsit add \'<sentence>\'.');
  const fields = fieldsFrom({ ...options, text: rest[0] });
  const refs = [...new Set([...(fields.refs || []), ...pathsIn(rest[0])])];
  const candidate = cleanRule({ ...fields, refs }, store.clean);
  if (!saysSomething(candidate.text)) throw new Refused('Not saved: nothing is left to remember once the secret is hidden.');

  const current = store.rules.filter((rule) => rule.status !== 'ended');
  const same = current.find((rule) => isSameRule(rule, candidate));
  if (same) {
    delete fields.text; // keep the wording that is already there
    merge(same, fields);
    same.status = 'active';
    store.save();
    const updated = store.find(same.id);
    say(`Already known, so ${updated.id} was updated and nothing added.\n${describe(updated)}`);
    notes(store, updated, say);
    return;
  }

  const related = options.asNew ? [] : current.filter((rule) => isRelated(rule, candidate));
  if (related.length) {
    say('NOT SAVED yet: a similar rule exists.');
    for (const rule of related.slice(0, 3)) say(describe(rule));
    const id = related[0].id;
    say(`If yours says the same, do nothing, or add what is new with: nsit update ${id} ...`);
    say(`If yours replaces it: nsit update ${id} --text '<sentence>' ...`);
    say('If it is a different rule: run the same nsit add again with --new.');
    return;
  }

  const rule = store.add({ ...fields, refs, who: fields.who?.trim() || gitUser(store.root), when: today() });
  store.save();
  say(`Saved.\n${describe(rule)}`);
  notes(store, rule, say);
}

function update(store, options, rest, say) {
  const rule = store.find(rest[0]);
  if (!rule || rest.length !== 1) throw new Refused('Give the id of one rule: nsit update <id> ... (see nsit list).');
  const fields = fieldsFrom(options);
  if (fields.text !== undefined && !saysSomething(store.clean(fields.text))) {
    throw new Refused('Not saved: nothing is left to remember once the secret is hidden.');
  }
  merge(rule, fields);
  store.save();
  const updated = store.find(rule.id);
  say(`Updated.\n${describe(updated)}`);
  notes(store, updated, say);
}

function end(store, options, rest, say) {
  const rule = store.find(rest[0]);
  if (!rule || rest.length !== 1) throw new Refused('Give the id of one rule: nsit end <id> (see nsit list).');
  rule.status = 'ended';
  rule.ended = { when: today(), reason: options.reason || 'ended by hand' };
  store.save();
  say(`Ended.\n${describe(store.find(rule.id))}`);
  section(store, say);
}

function list(store, options, rest, say) {
  const rules = store.rules.filter((rule) => options.all || rule.status !== 'ended');
  if (!rules.length) say('No rules saved.');
  for (const rule of rules) say(describe(rule));
}

const COMMANDS = { add, update, end, list };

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

module.exports = { run };
