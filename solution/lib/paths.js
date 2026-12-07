// Path rules: a glob such as `src/generated/`, `src/**/*.gen.js` or `*.lock`, matched against a
// path inside the project. Close to .gitignore: a pattern with no slash matches at any depth, and
// a pattern that matches a folder also matches everything in it.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// macOS and Windows treat src/Generated and src/generated as the same folder.
const FOLD = process.platform === 'darwin' || process.platform === 'win32';
const fold = (text) => (FOLD ? text.toLowerCase() : text);

const hasGlob = (text) => /[*?[]/.test(text);

function normalize(pattern) {
  return String(pattern).trim().replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
}

function globToRegex(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i];
    if (char === '*') {
      if (glob[i + 1] === '*') {
        const slash = glob[i + 2] === '/';
        out += slash ? '(?:.*/)?' : '.*';
        i += slash ? 2 : 1;
      } else out += '[^/]*';
    } else if (char === '?') out += '[^/]';
    else if (char === '[') {
      const end = glob.indexOf(']', i + 1);
      if (end === -1) out += '\\[';
      else {
        out += `[${glob.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`;
        i = end;
      }
    } else out += char.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  return out;
}

// Does the project-relative path `rel` fall under `pattern`?
function matches(rel, pattern) {
  const written = fold(normalize(pattern).replace(/\/+$/, ''));
  // `dir/**` names the folder and everything in it, the same as `dir/`, so `rm -rf dir` and
  // `cp a.js dir/` fall under it. It stays tied to the project root, as in .gitignore.
  const anchored = written.includes('/');
  const glob = written.replace(/(?:\/\*\*)+$/, '');
  const target = fold(rel);
  if (!glob || !target || target === '..' || target.startsWith('../')) return false;
  if (!anchored) {
    // At any depth: any part of the path.
    const re = new RegExp(`^${globToRegex(glob)}$`);
    return target.split('/').some((part) => re.test(part));
  }
  return new RegExp(`^${globToRegex(glob)}(?:/.*)?$`).test(target);
}

// The folder a pattern lives in, as far as it is written out (no glob characters).
function base(pattern) {
  const glob = normalize(pattern).replace(/\/+$/, '');
  if (!glob.includes('/')) return hasGlob(glob) ? '' : glob;
  const parts = glob.split('/');
  const fixed = [];
  for (const part of parts) {
    if (hasGlob(part)) break;
    fixed.push(part);
  }
  return fixed.join('/');
}

// Is `rel` a folder that holds what the pattern names (so removing it removes them too)?
function holds(rel, pattern) {
  const glob = normalize(pattern);
  if (!glob.replace(/\/+$/, '').includes('/') && hasGlob(glob)) return false;
  const fixed = fold(base(pattern));
  const target = fold(rel);
  if (!fixed || !target || target === '..' || target.startsWith('../')) return false;
  return target === '.' || fixed.startsWith(`${target}/`);
}

// The real path, with symlinks resolved as far as the path exists.
function real(file) {
  let existing = path.resolve(file);
  const rest = [];
  while (!fs.existsSync(existing) && path.dirname(existing) !== existing) {
    rest.unshift(path.basename(existing));
    existing = path.dirname(existing);
  }
  try {
    existing = fs.realpathSync.native(existing);
  } catch {
    // keep it as it is
  }
  return path.join(existing, ...rest);
}

// `file` as a path inside `root` ('a/b.js'), '.' for the root, or null if outside.
function relative(root, file, cwd = root) {
  if (typeof file !== 'string' || !file) return null;
  const expanded = file.replace(/^~(?=\/|$)/, os.homedir());
  const rel = path.relative(real(root), real(path.resolve(cwd, expanded))).split(path.sep).join('/');
  if (rel === '') return '.';
  if (rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) return null;
  return rel;
}

// Expands a shell glob like src/*.js against the disk. Unmatched globs stay as they are.
function expand(word, cwd, limit = 500) {
  if (!hasGlob(word)) return [word];
  const absolute = path.resolve(cwd, word.replace(/^~(?=\/|$)/, os.homedir()));
  const parts = absolute.split(path.sep);
  let found = [parts[0] || path.sep];
  for (const part of parts.slice(1)) {
    if (!part) continue;
    const next = [];
    for (const dir of found) {
      if (!hasGlob(part)) next.push(path.join(dir, part));
      else {
        let entries = [];
        try {
          entries = fs.readdirSync(dir);
        } catch {
          continue;
        }
        const re = new RegExp(`^${globToRegex(part)}$`);
        for (const entry of entries) if (re.test(entry) && (part.startsWith('.') || !entry.startsWith('.'))) next.push(path.join(dir, entry));
      }
      if (next.length > limit) break;
    }
    found = next.slice(0, limit);
    if (!found.length) return [word];
  }
  return found;
}

module.exports = { normalize, matches, holds, base, relative, expand, real, hasGlob };
