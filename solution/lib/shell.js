// Splits a Bash command into its simple commands, the way the shell would, closely enough to
// check them against rules. It never runs anything. Commands inside $( ), backticks, ( ),
// `bash -c '...'` and `eval` become commands of their own, in the order they run. Those that run
// in a shell of their own sit between { enter: true } and { leave: true }, so a `cd` there is
// not carried to the commands after it.

const MAX_DEPTH = 4;

// A list of commands that runs in a shell of its own.
const subshell = (list) => [{ enter: true, words: [], redirects: [] }, ...list, { leave: true, words: [], redirects: [] }];

// Reads one command line into tokens: words, operators, command separators and subshells.
function tokens(text, depth) {
  const out = [];
  let word = null; // the word being read, or null between words
  let quoted = false; // whether any part of the word was quoted
  const heredocs = [];
  let expectHeredoc = null;
  let i = 0;

  const finish = () => {
    if (word !== null) {
      if (expectHeredoc) {
        heredocs.push({ end: word, strip: expectHeredoc === '<<-' });
        expectHeredoc = null;
      } else out.push({ type: 'word', value: word, quoted });
    }
    word = null;
    quoted = false;
  };
  const add = (value) => {
    word = (word ?? '') + value;
  };
  // The text up to the matching close, minding quotes and nesting.
  const until = (start, open, close) => {
    let level = 1;
    let j = start;
    while (j < text.length) {
      const char = text[j];
      if (char === '\\') j += 2;
      else if (char === "'" && open !== '`') {
        const end = text.indexOf("'", j + 1);
        j = end === -1 ? text.length : end + 1;
      } else if (char === close && (open === close || --level === 0)) return j;
      else {
        if (char === open && open !== close) level++;
        j++;
      }
    }
    return text.length;
  };
  const inner = (body) => {
    if (depth < MAX_DEPTH) out.push({ type: 'sub', commands: subshell(commands(body, depth + 1)) });
  };

  while (i < text.length) {
    const char = text[i];
    const next = text[i + 1];
    if (char === ' ' || char === '\t') {
      finish();
      i++;
    } else if (char === '\n') {
      finish();
      out.push({ type: 'sep' });
      i++;
      // Skip the bodies of here-documents that started on this line.
      for (const doc of heredocs.splice(0)) {
        while (i < text.length) {
          const end = text.indexOf('\n', i);
          const line = text.slice(i, end === -1 ? text.length : end);
          i = end === -1 ? text.length : end + 1;
          if ((doc.strip ? line.replace(/^\t+/, '') : line) === doc.end) break;
        }
      }
    } else if (char === '#' && word === null) {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (char === '\\') {
      if (next === '\n') i += 2;
      else {
        add(next ?? '');
        quoted = true;
        i += 2;
      }
    } else if (char === "'") {
      const end = text.indexOf("'", i + 1);
      add(text.slice(i + 1, end === -1 ? text.length : end));
      quoted = true;
      i = end === -1 ? text.length : end + 1;
    } else if (char === '"') {
      let j = i + 1;
      let value = '';
      while (j < text.length && text[j] !== '"') {
        if (text[j] === '\\' && '"\\$`\n'.includes(text[j + 1])) {
          if (text[j + 1] !== '\n') value += text[j + 1];
          j += 2;
        } else if (text[j] === '$' && text[j + 1] === '(') {
          const end = until(j + 2, '(', ')');
          inner(text.slice(j + 2, end));
          value += text.slice(j, end + 1);
          j = end + 1;
        } else if (text[j] === '`') {
          const end = until(j + 1, '`', '`');
          inner(text.slice(j + 1, end));
          value += text.slice(j, end + 1);
          j = end + 1;
        } else value += text[j++];
      }
      add(value);
      quoted = true;
      i = j + 1;
    } else if (char === '$' && next === '(') {
      const end = until(i + 2, '(', ')');
      inner(text.slice(i + 2, end));
      add(text.slice(i, end + 1));
      i = end + 1;
    } else if (char === '`') {
      const end = until(i + 1, '`', '`');
      inner(text.slice(i + 1, end));
      add(text.slice(i, end + 1));
      i = end + 1;
    } else if ((char === '<' || char === '>') && next === '(') {
      // Process substitution: its own command, and a word for this one.
      const end = until(i + 2, '(', ')');
      inner(text.slice(i + 2, end));
      add(text.slice(i, end + 1));
      i = end + 1;
    } else if (char === '>' || char === '<' || (char === '&' && next === '>')) {
      // A digit right before a redirect is a file descriptor, not a word.
      if (word !== null && /^\d+$/.test(word) && !quoted) word = null;
      finish();
      const op = /^(&>>|&>|>>|>\||>&|<<<|<<-|<<|<>|<&|>|<)/.exec(text.slice(i))[0];
      i += op.length;
      if (op === '<<' || op === '<<-') expectHeredoc = op;
      out.push({ type: 'op', value: op });
    } else if (char === ';' || char === '&' || char === '|') {
      finish();
      i += next === char || (char === '|' && next === '&') ? 2 : 1;
      out.push({ type: 'sep' });
    } else if ((char === '(' || char === ')') && !(word !== null && char === '(' && /=$/.test(word))) {
      finish();
      if (char === '(') {
        const end = until(i + 1, '(', ')');
        inner(text.slice(i + 1, end));
        i = end + 1;
      } else i++;
      out.push({ type: 'sep' });
    } else {
      add(char);
      i++;
    }
  }
  finish();
  return out;
}

const WRAPPERS = new Set(['sudo', 'command', 'builtin', 'exec', 'time', 'nice', 'nohup', 'env', 'doas', 'stdbuf']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);

// Drops variable assignments and wrappers such as `sudo` or `env` from the front.
function bare(words) {
  let i = 0;
  while (i < words.length) {
    const word = words[i];
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) i++;
    else if (WRAPPERS.has(word)) {
      i++;
      while (i < words.length && /^-/.test(words[i])) i++; // their own options
    } else break;
  }
  return words.slice(i);
}

// Each simple command: { words, redirects: [{ op, target }] }.
function commands(text, depth = 0) {
  if (typeof text !== 'string') return [];
  const list = [];
  let current = { words: [], redirects: [] };
  let pendingOp = null;
  const push = () => {
    if (current.words.length || current.redirects.length) list.push(current);
    current = { words: [], redirects: [] };
  };
  for (const token of tokens(text, depth)) {
    if (token.type === 'sub') list.push(...token.commands); // before the command that uses it
    else if (token.type === 'sep') {
      pendingOp = null;
      push();
    } else if (token.type === 'op') pendingOp = token.value;
    else if (pendingOp) {
      current.redirects.push({ op: pendingOp, target: token.value });
      pendingOp = null;
    } else if (!current.words.length && !token.quoted && /^[{}!]$|^(then|do|else|elif|if|while|until|fi|done)$/.test(token.value)) {
      // Shell grammar words start a new command.
    } else current.words.push(token.value);
  }
  push();

  const result = [];
  for (const command of list) {
    if (command.enter || command.leave) {
      result.push(command);
      continue;
    }
    command.words = bare(command.words);
    result.push(command);
    const [name, ...args] = command.words;
    if (depth >= MAX_DEPTH) continue;
    if (SHELLS.has(name)) {
      const flag = args.findIndex((arg) => /^-[a-z]*c[a-z]*$/.test(arg));
      if (flag !== -1 && args[flag + 1] !== undefined) result.push(...subshell(commands(args[flag + 1], depth + 1)));
    } else if (name === 'eval') result.push(...commands(args.join(' '), depth + 1));
    else if (name === 'xargs') {
      // The command xargs runs, after its own options (a guess when an option takes a value).
      const start = args.findIndex((arg) => !arg.startsWith('-'));
      if (start !== -1) result.push({ words: bare(args.slice(start)), redirects: [] });
    }
  }
  return result;
}

// A command as one line of plain words, for matching a rule's command pattern.
const commandText = (command) => command.words.join(' ');

module.exports = { commands, commandText };
