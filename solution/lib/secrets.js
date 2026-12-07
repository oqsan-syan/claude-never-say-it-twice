// The secret gate. All text passes through it before it is saved or printed, and again when the
// store is loaded. A secret becomes [secret]. When in doubt it hides, but ordinary rules (paths,
// branch names, commit hashes, package names, commands) must come through unchanged.
const fs = require('node:fs');
const path = require('node:path');

const MARK = '[secret]';

// Shapes of well-known keys: the ./check patterns and a few more.
const KNOWN = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /(?<![A-Za-z0-9])sk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/g,
  /(?:ghp|gho|ghs|ghu|ghr)_[A-Za-z0-9]{30,}/g,
  /github_pat_[A-Za-z0-9_]{30,}/g,
  /npm_[A-Za-z0-9]{30,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /xox[abprs]-[A-Za-z0-9-]{10,}/g,
  /(?<![A-Za-z0-9])(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}/g,
  /AIza[0-9A-Za-z_-]{30,}/g,
  /glpat-[A-Za-z0-9_-]{20,}/g,
  /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g,
  /(?<![A-Za-z0-9:])\d{8,10}:[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])/g, // Telegram bot token
];

// These hide only their captured part.
// A webhook URL is a password: anyone who has it can post. Its path is hidden, the host stays.
const URL_REST = "[^\\s'\"`<>)\\]]+";
const KNOWN_PART = [
  /[a-z][a-z0-9+.-]*:\/\/([^/\s:@]*:[^/\s@]+)@/dgi, // login in a URL
  /bearer\s+((?=[A-Za-z._~+/=-]*\d)[A-Za-z0-9._~+/=-]{16,})/dgi,
  new RegExp(`hooks\\.slack\\.com/(?:services|workflows|triggers)/(${URL_REST})`, 'dgi'),
  new RegExp(`discord(?:app)?\\.com/api/webhooks/(${URL_REST})`, 'dgi'),
  new RegExp(`(?:webhook\\.office\\.com/webhookb2|outlook\\.office\\.com/webhook)/(${URL_REST})`, 'dgi'),
  new RegExp(`hooks\\.zapier\\.com/hooks/catch/(${URL_REST})`, 'dgi'),
  new RegExp(`api\\.telegram\\.org/bot(${URL_REST})`, 'dgi'),
  // A credential in a query string: ?token=…, &key=…, &sig=…
  /[?&](?:token|access_token|auth|auth_token|key|api_key|apikey|secret|sig|signature|password|pwd|code)=([^&#\s'"`<>)]+)/dgi,
];

const PASSWORD_WORD = /password|passwd|passphrase|pwd/i;
// Names like TOKEN_TTL or KEY_PATH are settings about a secret, not the secret.
const ABOUT_A_SECRET = /^(length|len|min|max|expiry|expires|ttl|timeout|file|path|dir|url|uri|name|field|type|header|var|env|policy|rotation|id)$/;
const NOT_A_PASSWORD = new Set(
  ('not no in on at a an the to by of from with for under only also now still never always there here ' +
    'read set kept held sent shared saved wrong correct optional required needed missing empty ' +
    'different same secret env environment variable variables vault 1password lastpass bitwarden ' +
    'null none true false undefined string ' +
    'mask hash redact use ask encrypt rotate store keep')
    .split(' '),
);

function nameParts(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_.-]+/)
    .filter(Boolean)
    .map((part) => part.toLowerCase());
}

// 'strong': whatever follows is the secret. 'weak': only if it looks like a value.
function secretName(name) {
  const parts = nameParts(name);
  if (!parts.length || (parts.length > 1 && ABOUT_A_SECRET.test(parts.at(-1)))) return null;
  if (/password|passwd|passphrase|secret|apikey|token(?!iz)/.test(parts.join(''))) return 'strong';
  const some = parts.some((part) => /^(key|keys|pass|pwd|auth|dsn|cred|creds|credential|credentials|pin)$/.test(part));
  if (!some) return null;
  return /^[A-Z0-9_]+$/.test(name) && name.includes('_') ? 'strong' : 'weak';
}

function isPathLike(value) {
  return /^\.{1,2}\//.test(value) || /\/[\w.-]*\.[a-z0-9]{1,5}$/i.test(value) || /^[a-z][\w.-]*(\/[a-z][\w.-]*)+\/?$/.test(value);
}

function isPlaceholder(value) {
  return (
    !value ||
    value.startsWith(MARK) ||
    /^(\$|<|\*{3}|\.{3}|process\.env|os\.environ|import\.meta)/.test(value) ||
    /^(true|false|null|none|undefined)$/i.test(value) ||
    isPathLike(value)
  );
}

function looksLikeValue(value) {
  return value.length >= 6 && (/\d/.test(value) || /[!@#$%^&*+=]/.test(value));
}

// The value that starts at `from`, without quotes or trailing punctuation.
function valueAt(text, from) {
  const rest = text.slice(from);
  const quoted = /^(["'`])([^\n]*?)\1/.exec(rest);
  if (quoted) return { value: quoted[2], start: from + 1, end: from + 1 + quoted[2].length };
  const opening = /^["'`]/.test(rest) ? 1 : 0;
  const bare = /^[^\s"'`,;&]*/.exec(rest.slice(opening))[0];
  const value = bare.startsWith(MARK) ? bare : bare.replace(/[.!?:)\]}]+$/, '');
  return { value, start: from + opening, end: from + opening + value.length };
}

// NAME=value and name: value
function assignments(text, spans) {
  for (const match of text.matchAll(/(?<![A-Za-z0-9])([A-Za-z_][A-Za-z0-9_.-]*)["'`]?[ \t]*(=|:(?!\/\/))[ \t]*/g)) {
    const kind = secretName(match[1]);
    if (!kind) continue;
    const { value, start, end } = valueAt(text, match.index + match[0].length);
    if (isPlaceholder(value)) continue;
    const password = PASSWORD_WORD.test(match[1]);
    let hide;
    if (match[2] === '=') hide = kind === 'strong' || looksLikeValue(value);
    else if (password) hide = !NOT_A_PASSWORD.has(value.toLowerCase());
    else hide = looksLikeValue(value);
    if (hide) spans.push([start, end]);
  }
}

// "the database password is X", "token for the release bot: X", "the key X"
function phrases(text, spans) {
  const cue = '(password|passwd|passphrase|pwd|token|secret|api[ -]?key|access key|private key|key|credential|pin)s?';
  const between = '(?:[ \\t]+(?:for|of|to|on|in)(?:[ \\t]+[\\w\'-]+){1,4}?)?';
  const bracket = '(?:[ \\t]*\\([^()\\n]{1,30}\\))?'; // "API key (staging): X"
  const stated = new RegExp(`\\b${cue}\\b${between}${bracket}(?:[ \\t]+(?:is|was|are)[ \\t]+(?:now[ \\t]+)?|[ \\t]*[:=][ \\t]*)`, 'gi');
  for (const match of text.matchAll(stated)) {
    const word = match[1].toLowerCase();
    const { value, start, end } = valueAt(text, match.index + match[0].length);
    if (isPlaceholder(value)) continue;
    let hide;
    if (word === 'pin') hide = /^\d{4,}$/.test(value);
    else if (PASSWORD_WORD.test(word)) {
      hide = value.length >= 3 && !NOT_A_PASSWORD.has(value.toLowerCase()) && !/^[a-z]+(ed|ing|ly)$/.test(value);
    } else hide = looksLikeValue(value);
    if (hide) spans.push([start, end]);
  }

  const direct = new RegExp(`\\b(?:password|passwd|token|secret|api[ -]?key|key)[ \\t]+(?=["'\`]?[A-Za-z0-9_+=!#$%^&*-]{8,})`, 'gi');
  for (const match of text.matchAll(direct)) {
    const { value, start, end } = valueAt(text, match.index + match[0].length);
    if (/^[A-Za-z0-9_+=!#$%^&*-]{8,}$/.test(value) && /[A-Za-z]/.test(value) && /\d.*\d.*\d/.test(value)) {
      spans.push([start, end]);
    }
  }
}

// A digit together with mixed case or a symbol: too odd to be a word or a tool name.
function isOdd(value) {
  return (
    looksLikeValue(value) &&
    !isPlaceholder(value) &&
    /\d/.test(value) &&
    ((/[a-z]/.test(value) && /[A-Z]/.test(value)) || /[!@#$%^&*+=]/.test(value))
  );
}

// "set the token to X", "use X as the password", "login: admin / X"
function otherPhrases(text, spans) {
  for (const match of text.matchAll(/\b(?:password|passwd|token|secret|api[ -]?key|key)[ \t]+(?:to|as)[ \t]+/gi)) {
    const { value, start, end } = valueAt(text, match.index + match[0].length);
    if (!isPlaceholder(value) && looksLikeValue(value) && /\d/.test(value) && /[A-Za-z]/.test(value)) spans.push([start, end]);
  }
  const before = /(?<![^\s"'`(])([^\s"'`(),;]{6,})(?=["'`]?[ \t]+as[ \t]+(?:the |a |an |its |our )?(?:[\w-]+ )?(?:password|passwd|token|secret|api[ -]?key)\b)/dgi;
  const login = /\b(?:log[ -]?in|sign[ -]?in|creds?|credentials?)\b[^\n]{0,20}?[\w.@-]+[ \t]*[:/][ \t]*([^\s"'`,;]+)/dgi;
  for (const pattern of [before, login]) {
    for (const match of text.matchAll(pattern)) {
      const value = match[1].replace(/[.?:)\]}]+$/, '');
      if (isOdd(value)) spans.push([match.indices[1][0], match.indices[1][0] + value.length]);
    }
  }
}

// Passwords given to a command: `curl -u user:X`, `--password X`, `mysql -pX`.
// Other -p options (`mkdir -p`, `ssh -p 2222`) are not passwords.
const MYSQL = '(?:mysql|mysqldump|mysqladmin|mysqlimport|mysqlshow|mysqlcheck|mariadb|mariadb-dump)';
const ARG = '["\']?([^\\s"\'`;|&(]+)';
function commandPasswords(text, spans) {
  const patterns = [
    new RegExp(`\\bcurl\\b[^\\n;|&]*?[ \\t](?:-u|--user)(?:[ \\t]+|=)?["']?[^\\s:"'@/]+:${ARG}`, 'dg'),
    new RegExp(`(?:^|[ \\t])--(?:password|passwd|pass)[ \\t]+(?!-)${ARG}`, 'dgm'),
    new RegExp(`\\b${MYSQL}\\b[^\\n;|&]*?[ \\t]-p${ARG}`, 'dg'),
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const value = match[1].replace(/[.!?:)\]}]+$/, '');
      if (value.length < 3 || isPlaceholder(value)) continue;
      spans.push([match.indices[1][0], match.indices[1][0] + value.length]);
    }
  }
}

// "password hunter2" and "the staging password tulip.": a value right after the word, with no "is".
// Words that often follow "password" (manager, reset, prompt) are not values.
const AFTER_PASSWORD = new Set(
  ('manager managers reset resets prompt prompts policy policies field fields hash hashes hashing change changes ' +
    'rotation length file files path name type expiry login auth authentication strength generator protected ' +
    'protection check checks rule rules form input box screen page flow storage store vault leak leaks ' +
    'first later now again too also yet once twice instead either anyway here there today soon below above ' +
    'locally manually separately safely securely only it them this that these those')
    .split(' '),
);
function bareValueAfterPassword(text, spans) {
  for (const match of text.matchAll(/\b(?:password|passwd|passphrase)[ \t]+(?=["'`]?[^\s"'`])/gi)) {
    const { value, start, end } = valueAt(text, match.index + match[0].length);
    if (value.length < 3 || isPlaceholder(value)) continue;
    const word = value.toLowerCase();
    if (NOT_A_PASSWORD.has(word) || AFTER_PASSWORD.has(word) || /^(is|was|are|were|for|of|to|on|in|and|or|as|=|:)$/.test(word)) continue;
    const odd = /\d/.test(value) || /[!@#$%^&*+=]/.test(value);
    // A plain word only when it ends the clause: "password tulip." but not "password tulip works".
    const ends = /^\s*([.,;!?)]|$)/.test(text.slice(end).replace(/^["'`]/, ''));
    if (odd ? value.length >= 4 : ends && /^[A-Za-z]+$/.test(value) && !/^[a-z]+(ed|ing|ly)$/.test(word)) spans.push([start, end]);
  }
}

function isRandomPart(part, before) {
  if (part.length < 16 || !/\d/.test(part) || !/[A-Za-z]/.test(part)) return false;
  // Commit hashes are up to 40 hex characters.
  if (/^[0-9a-f]+$/i.test(part)) return part.length > 40 && !/sha(256|512)[:-]$/i.test(before);
  if (/[a-z]/.test(part) && /[A-Z]/.test(part)) {
    // Names such as useOAuth2TokenHandler are mostly made of words; random strings aren't.
    const inWords = (part.match(/[A-Z]?[a-z]{3,}/g) || []).join('').length;
    return inWords / part.length < 0.55;
  }
  return part.match(/\d+/g).length >= 3;
}

// Any other webhook URL: the path after a `webhook(s)` or `hook(s)` segment, if a part of it
// looks random (8 or more characters with a digit). https://ci.example.com/hooks/build stays.
function webhookPaths(text, spans) {
  const url = new RegExp(`[a-z][a-z0-9+.-]*://[^\\s/]+/(?:[^\\s/?#]+/)*?(?:web)?hooks?/(${URL_REST})`, 'dgi');
  for (const match of text.matchAll(url)) {
    const rest = match[1].replace(/[.,;:!?]+$/, '');
    if (rest.split(/[/?&=#]/).some((part) => part.length >= 8 && /\d/.test(part))) {
      spans.push([match.indices[1][0], match.indices[1][0] + rest.length]);
    }
  }
}

// Long random-looking strings with no label.
function randomStrings(text, spans) {
  for (const match of text.matchAll(/[A-Za-z0-9_+=-]{20,}/g)) {
    const before = text.slice(0, match.index);
    if (match[0].split(/[_+=-]/).some((part) => isRandomPart(part, before))) {
      spans.push([match.index, match.index + match[0].length]);
    }
  }
}

// --- the project's .env files ---

function envFiles(root, dir = root, depth = 0, found = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (depth < 3 && !/^(node_modules|\.git|dist|build|vendor)$/.test(entry.name)) envFiles(root, full, depth + 1, found);
    } else if (/^\.env($|\.)/.test(entry.name) && !/\.(example|sample|template)$/.test(entry.name)) {
      found.push(full);
    }
  }
  return found;
}

function parseEnv(content) {
  const pairs = [];
  const line = /^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_.-]*)[ \t]*=[ \t]*(?:"((?:\\.|[^"\\])*)"|'([^']*)'|([^\r\n]*))/gm;
  for (const match of content.matchAll(line)) {
    const value = match[2] ?? match[3] ?? match[4].replace(/(^|\s+)#.*$/, '');
    pairs.push([match[1], value.trim()]);
  }
  return pairs;
}

function isHarmless(value) {
  if (value.length < 6 || /^v?\d{1,8}(\.\d+)*$/.test(value)) return true;
  if (/^(true|false|development|production|staging|localhost|127\.0\.0\.1|0\.0\.0\.0|verbose|disabled|enabled)$/i.test(value)) return true;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    // A URL is harmless without a login, a query or a random-looking piece.
    const rest = value.replace(/^[^:]+:\/\//, '');
    return !/[@?#]/.test(rest) && !rest.split('/').slice(1).some((part) => part.length >= 8 && /\d/.test(part) && /[A-Za-z]/.test(part));
  }
  if (/^\.{0,2}\/[\w./-]+$/.test(value) || /^[\w.-]+(\/[\w.-]+)*\.(db|json|js|ts|txt|log|sqlite|ya?ml|md|csv)$/.test(value)) return true;
  return /^[a-z]{1,15}([-_ ][a-z]{1,15})*$/.test(value); // plain words, such as an app name
}

function envSecrets(root) {
  const values = new Set();
  for (const file of root ? envFiles(root) : []) {
    let content;
    try {
      content = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const [name, value] of parseEnv(content)) {
      const login = /:\/\/[^/\s:@]*:([^/\s@]+)@/.exec(value);
      if (login && login[1].length >= 3) values.add(login[1]);
      const named = secretName(name) && !ABOUT_A_SECRET.test(nameParts(name).at(-1));
      const hide = named
        ? value.length >= 3 && !/^(true|false|null|none|password|secret|token|key)$/i.test(value)
        : !isHarmless(value);
      if (!hide) continue;
      values.add(value);
      for (const part of value.split(/\\n|\n/)) if (part.length >= 16) values.add(part);
    }
  }
  return [...values].sort((a, b) => b.length - a.length);
}

function envSpans(text, values, spans) {
  for (const value of values) {
    for (let at = text.indexOf(value); at !== -1; at = text.indexOf(value, at + 1)) {
      const end = at + value.length;
      // A short value only counts as a whole word, so it doesn't eat parts of other words.
      if (value.length < 8 && (/[A-Za-z0-9]/.test(text[at - 1] || '') || /[A-Za-z0-9]/.test(text[end] || ''))) continue;
      spans.push([at, end]);
    }
  }
}

function replaceSpans(text, spans) {
  spans.sort((a, b) => a[0] - b[0]);
  let result = '';
  let done = 0;
  let open = null;
  for (const [start, end] of spans) {
    if (open && start <= open[1]) {
      open[1] = Math.max(open[1], end);
      continue;
    }
    if (open) {
      result += text.slice(done, open[0]) + MARK;
      done = open[1];
    }
    open = [start, end];
  }
  if (open) {
    result += text.slice(done, open[0]) + MARK;
    done = open[1];
  }
  return result + text.slice(done);
}

// Reads the .env files once and returns clean(text). The values are only held in memory.
function createGate(root) {
  const values = envSecrets(root);
  return function clean(text) {
    if (typeof text !== 'string') return text;
    const spans = [];
    for (const pattern of KNOWN) {
      for (const match of text.matchAll(pattern)) spans.push([match.index, match.index + match[0].length]);
    }
    for (const pattern of KNOWN_PART) {
      for (const match of text.matchAll(pattern)) spans.push([...match.indices[1]]);
    }
    envSpans(text, values, spans);
    webhookPaths(text, spans);
    assignments(text, spans);
    phrases(text, spans);
    otherPhrases(text, spans);
    commandPasswords(text, spans);
    bareValueAfterPassword(text, spans);
    randomStrings(text, spans);
    // Never rewrite a mark that is already there.
    const marks = [...text.matchAll(/\[secret\]/g)].map((m) => [m.index, m.index + MARK.length]);
    const fresh = spans.filter(([start, end]) => !marks.some(([from, to]) => start >= from && end <= to));
    return replaceSpans(text, fresh);
  };
}

module.exports = { MARK, createGate };
