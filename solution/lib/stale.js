// Paths a rule names that are not there any more. Worked out afresh each time: a stale rule stays
// active, and what it blocks stays blocked. Nothing here writes anything.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { base, normalize, hasGlob } = require('./paths.js');
const { items, lineHash, readClaudeMd } = require('./claude-md.js');

const EXTENSION = /\.(js|mjs|cjs|ts|tsx|jsx|json|md|py|go|rs|rb|java|kt|swift|c|h|cpp|hpp|cs|php|sql|ya?ml|toml|sh|css|scss|html|vue|svelte|txt|xml|ini|cfg|conf|lock)$/i;

function git(root, args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: 3000, maxBuffer: 20 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
  return { status: result.error ? null : result.status, out: result.stdout || '' };
}

// Every file of the project that git does not ignore, or null without git.
function projectFiles(root) {
  const listed = git(root, ['ls-files', '-co', '--exclude-standard']);
  return listed.status === 0 ? listed.out.split('\n').filter(Boolean) : null;
}

// The path as written in a rule, or null if it is not something that can be looked up: a URL
// route, a package or branch name, a pattern, a word like `console.log`.
function candidate(root, ref) {
  if (/^[/~@-]|:\/\/|[<>{}$*?[\]:\s\\]/.test(ref)) return null;
  const folder = ref.endsWith('/');
  const plain = ref.replace(/^(\.\/)+/, '').replace(/\/+$/, '');
  if (!plain || plain.split('/').some((part) => part === '..' || part === '.')) return null;
  if (/^(node|vue|next|nuxt|express|react|three|chart|d3|ember|backbone)\.js$/i.test(plain)) return null; // names, not files
  if (EXTENSION.test(plain)) return { plain, folder };
  if (!plain.includes('/')) return folder ? { plain, folder } : null;
  // `application/json` or `feature/x` is not a path unless the first folder is real.
  return folder || fs.existsSync(path.join(root, plain.split('/')[0])) ? { plain, folder } : null;
}

// "Never create `legacy/`": its not being there is the point.
function forbidsMaking(text, ref) {
  const escaped = ref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b(never|don't|dont|do not|must not|no)\\b[^.;]{0,30}\\b(create|add|commit|introduce|make|write)\\b[^.;]{0,40}${escaped}`, 'i').test(text);
}

function exists(root, files, { plain, folder }) {
  if (fs.existsSync(path.join(root, plain))) return true;
  // Written from a subfolder, or as a bare file name.
  return Boolean(files) && files.some((file) => (folder ? `/${file}`.includes(`/${plain}/`) : file === plain || file.endsWith(`/${plain}`)));
}

const ignored = (root, { plain, folder }) => git(root, ['check-ignore', '-q', '--', folder ? `${plain}/` : plain]).status === 0;

// Where git says it went: renames not yet committed, then the history, newest first.
function renames(root) {
  const staged = git(root, ['diff', '--cached', '-M', '--name-status', '--diff-filter=R']).out;
  const history = git(root, ['log', '-M', '--name-status', '--diff-filter=R', '--format=', '-n', '300']).out;
  return `${staged}\n${history}`
    .split('\n')
    .map((line) => line.split('\t'))
    .filter((parts) => parts.length === 3)
    .map(([, from, to]) => [from, to]);
}

function renamedTo(root, moves, { plain }) {
  let at = plain;
  for (let step = 0; step < 5; step++) {
    const move = moves.find(([from]) => from === at) || moves.find(([from, to]) => from.startsWith(`${at}/`) && to.endsWith(from.slice(at.length)));
    if (!move) return null;
    const [from, to] = move;
    at = from === at ? to : to.slice(0, to.length - (from.length - at.length));
    if (fs.existsSync(path.join(root, at))) return at;
  }
  return null;
}

// The other files of the folder it was in.
function nearby(files, { plain }) {
  const folder = path.posix.dirname(plain);
  return (files || []).filter((file) => path.posix.dirname(file) === folder).slice(0, 8);
}

function named(rule) {
  const scoped = rule.where.paths.map((glob) => (hasGlob(normalize(glob)) ? base(glob) : glob)).filter(Boolean);
  return [...new Set([...rule.refs, ...scoped])];
}

// [{ rule, ref, renamed, nearby, number }]: `number` is the CLAUDE.md line, if the rule is one.
function staleRefs(store) {
  const { root } = store;
  const rules = store.rules.filter((rule) => rule.status === 'active');
  if (!rules.some((rule) => named(rule).length)) return [];
  const files = projectFiles(root);
  let moves = null;
  let lines = null;
  const found = [];
  for (const rule of rules) {
    for (const ref of named(rule)) {
      const what = candidate(root, ref);
      if (!what || rule.kept?.includes(ref) || rule.until?.value === ref || forbidsMaking(rule.text, ref)) continue;
      // Without a list of files, a bare name can't be looked for.
      if ((!files && !what.plain.includes('/')) || exists(root, files, what) || ignored(root, what)) continue;
      moves ||= renames(root);
      lines ||= items(readClaudeMd(root) || '').map((item) => ({ ...item, line: lineHash(item.text, store.clean) }));
      const renamed = renamedTo(root, moves, what);
      found.push({
        rule,
        ref,
        renamed: renamed && what.folder ? `${renamed}/` : renamed,
        nearby: renamed ? [] : nearby(files, what),
        number: lines.find((item) => item.line === rule.line)?.number || null,
      });
    }
  }
  return found;
}

module.exports = { staleRefs };
