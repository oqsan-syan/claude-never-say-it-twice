// End conditions: when a rule with `until` stops applying. Reads git and the disk only, never the
// network. Whenever it can't be sure, the rule stays.
//
// The first look at a condition (when the rule is saved) only records where things stand. A
// condition that is already met then is never acted on: it is more likely a typo than an event.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { relative } = require('./paths.js');
const { today } = require('./store.js');

function git(root, args, input) {
  const result = spawnSync('git', args, {
    cwd: root,
    input,
    encoding: 'utf8',
    timeout: 3000,
    maxBuffer: 20 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  });
  return { status: result.error ? null : result.status, out: (result.stdout || '').trim() };
}

const commitOf = (root, ref) => {
  const found = git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  return found.status === 0 ? found.out : null;
};

const isAncestor = (root, commit, of) => git(root, ['merge-base', '--is-ancestor', commit, of]).status === 0;

const branchName = (value) => value.replace(/^refs\/(heads|remotes)\//, '').replace(/^origin\//, '');

const validBranch = (name) => /^[^-\s~^:?*[\\][^\s~^:?*[\\]*$/.test(name) && !name.includes('..');

const result = (met, why, extra) => ({ met, why, ...extra });

// The branches a merge counts into: the default one, local or already fetched.
function targets(root, name) {
  const head = git(root, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']);
  const names = new Set(['main', 'master']);
  if (head.status === 0) names.add(head.out.replace('refs/remotes/origin/', ''));
  const found = [];
  for (const branch of names) {
    if (branch === name) continue;
    for (const [label, ref] of [[branch, `refs/heads/${branch}`], [`origin/${branch}`, `refs/remotes/origin/${branch}`]]) {
      const commit = commitOf(root, ref);
      if (commit) found.push({ label, commit });
    }
  }
  return found;
}

// Did a merge commit bring this very commit in?
function mergedBy(root, commit, target) {
  const merges = git(root, ['rev-list', '--merges', '--parents', `${commit}..${target}`]);
  return merges.status === 0 && merges.out.split('\n').some((line) => line.split(' ').slice(2).includes(commit));
}

function patchIds(root, args) {
  const patch = git(root, args);
  if (patch.status !== 0 || !patch.out) return [];
  const ids = git(root, ['patch-id', '--stable'], `${patch.out}\n`);
  return ids.status === 0 ? ids.out.split('\n').filter(Boolean).map((line) => line.split(' ')[0]) : [];
}

// A commit that is not in the target's history: are its changes there anyway (squash merge)?
function squashed(root, commit, target) {
  const base = git(root, ['merge-base', target.commit, commit]);
  if (base.status !== 0) return result('unknown', `it shares no history with ${target.label} here`);
  const changed = git(root, ['diff', '--quiet', base.out, commit]).status;
  if (changed === 0) return result('no', 'it changes nothing yet');
  if (changed !== 1) return result('unknown', 'git could not compare it');
  // Merging it now: if the target would not change, everything it did is there already.
  const merge = git(root, ['merge-tree', '--write-tree', target.commit, commit]);
  if (merge.status === 0) {
    const tree = git(root, ['rev-parse', `${target.commit}^{tree}`]);
    if (tree.status === 0 && merge.out.split('\n')[0] === tree.out) {
      return result('yes', `its changes are all in ${target.label} (squash merge or cherry-pick)`);
    }
    return result('no', `${target.label} does not have its changes`);
  }
  if (merge.status !== 1) return result('unknown', 'this git can\'t check for a squash merge');
  // A conflict: the target changed the same lines since, or the branch is simply not merged.
  const [whole] = patchIds(root, ['diff', base.out, commit]);
  const there = patchIds(root, ['log', '-p', '--no-merges', '--format=commit %H', '-n', '200', `${base.out}..${target.commit}`]);
  if (whole && there.includes(whole)) {
    return result('probably', `a commit in ${target.label} makes the same changes, and those lines changed again since`);
  }
  return result('no', `${target.label} does not have its changes`);
}

const inTarget = (root, commit, target) => isAncestor(root, commit, target.commit) || squashed(root, commit, target).met === 'yes';

// Is this commit of the branch merged into this target? `seen` is a commit the branch was at when
// the target did not have it yet.
function mergedInto(root, commit, target, seen) {
  if (!isAncestor(root, commit, target.commit)) return squashed(root, commit, target);
  if (mergedBy(root, commit, target.commit)) return result('yes', `a merge commit brought it into ${target.label}`);
  // A fast-forward looks the same as a branch that has no commits of its own. Only having seen it
  // ahead tells them apart.
  if (seen && inTarget(root, seen, target)) return result('yes', `the commits seen on it are now in ${target.label}`);
  return result('no', 'no commits of its own have been seen on it');
}

const RANK = { yes: 3, probably: 2, unknown: 1, no: 0 };
const best = (results) => results.reduce((a, b) => (RANK[b.met] > RANK[a.met] ? b : a));
const worst = (results) => results.reduce((a, b) => (RANK[b.met] < RANK[a.met] ? b : a));

function branchMerged(root, rule, seen) {
  const name = branchName(rule.until.value);
  if (!validBranch(name)) return result('unknown', 'that is not a branch name');
  if (git(root, ['rev-parse', '--git-dir']).status !== 0) return result('unknown', 'this is not a git repository');
  if (git(root, ['rev-parse', '--is-shallow-repository']).out === 'true') return result('unknown', 'this clone is shallow, with part of the history missing');
  const into = targets(root, name);
  if (!into.length) return result('unknown', 'there is no main or master branch here');

  const last = seen?.tip && commitOf(root, seen.tip);
  let tips = [...new Set([commitOf(root, `refs/heads/${name}`), commitOf(root, `refs/remotes/origin/${name}`)].filter(Boolean))];
  // A copy that is only behind the other one says nothing more.
  tips = tips.filter((tip) => !tips.some((other) => other !== tip && isAncestor(root, tip, other)));

  if (tips.length) {
    // A new commit that no target has yet is worth remembering: a fast-forward or a deletion may follow.
    const ahead = tips.find((tip) => !into.some((target) => isAncestor(root, tip, target.commit)));
    const found = worst(tips.map((tip) => best(into.map((target) => mergedInto(root, tip, target, last)))));
    return { ...found, tip: ahead };
  }

  // The branch is gone.
  if (last) {
    const found = best(into.map((target) => (isAncestor(root, last, target.commit) ? result('yes', `the branch is deleted, and its last commit seen here is in ${target.label}`) : squashed(root, last, target))));
    if (found.met === 'no') return result('unknown', 'the branch is deleted, and its last commit seen here is not in the main branch');
    return found;
  }
  const subject = new RegExp(`^Merge (?:(?:remote-tracking )?branch '(?:origin/)?${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'|pull request #\\d+ from [^/\\s]+/${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$)`);
  for (const target of into) {
    const log = git(root, ['log', '--merges', '--format=%s', `--since=${rule.when} 00:00`, '-n', '200', target.commit]);
    if (log.status === 0 && log.out.split('\n').some((line) => subject.test(line))) {
      return result('probably', `the branch is gone, and ${target.label} has a merge commit that names it`);
    }
  }
  return result('unknown', `no branch named ${name} is known here`);
}

// For a rule with a check, a file condition counts only once it is committed: a temporary move or
// a file made by hand must not lift a block.
function fileCondition(root, rule, committed) {
  const gone = rule.until.type === 'file-gone';
  const rel = relative(root, rule.until.value);
  if (!rel || rel === '.') return result('unknown', 'that path is not inside the project');
  const exists = fs.existsSync(path.join(root, rel));
  if (exists === gone) return result('no', gone ? 'it is still there' : 'it is not there');
  const found = result('yes', `\`${rel}\` ${gone ? 'is gone' : 'now exists'}`);
  if (!committed) return found;
  if (git(root, ['rev-parse', '--verify', '--quiet', 'HEAD']).status !== 0) return result('unknown', 'there is no commit to confirm it');
  const inHead = git(root, ['cat-file', '-e', `HEAD:${rel}`]).status === 0;
  if (!gone) return inHead ? found : result('no', `\`${rel}\` is there but not committed`);
  if (inHead) return result('no', `the removal of \`${rel}\` is not committed`);
  const removal = git(root, ['log', '-1', '--format=%h', '--no-renames', '--diff-filter=D', 'HEAD', '--', rel]);
  return removal.status === 0 && removal.out ? found : result('unknown', `\`${rel}\` is not there, but no commit on this branch removed it`);
}

// Where the condition stands now: { met: 'yes' | 'probably' | 'no' | 'unknown', why, tip? }.
function evaluate(root, rule, { committed = Boolean(rule.check), seen = rule.untilSeen } = {}) {
  const { type, value } = rule.until;
  if (type === 'date') return today() > value ? result('yes', `${value} has passed`) : result('no', `it holds through ${value}`);
  if (type === 'branch-merged') return branchMerged(root, rule, seen);
  return fileCondition(root, rule, committed);
}

function describeUntil(until) {
  if (until.type === 'branch-merged') return `until branch ${until.value} is merged`;
  if (until.type === 'file-exists') return `until \`${until.value}\` exists`;
  if (until.type === 'file-gone') return `until \`${until.value}\` is gone`;
  return `until ${until.value} is over`;
}

// The first look, when a rule gets its condition.
function baseline(root, rule) {
  const now = evaluate(root, rule, { committed: false, seen: undefined });
  const met = now.met === 'yes' || now.met === 'probably';
  rule.untilSeen = { state: met ? 'met' : 'waiting' };
  if (now.tip) rule.untilSeen.tip = now.tip;
  return now;
}

const ALREADY = 'it was already met when the rule was saved, so the rule is never ended by itself';

// Looks at every active rule with a condition (or only at `only`), ends those whose condition has
// been met since they were saved, and saves. Returns { ended: [{ rule, why }], open: [{ rule,
// met: 'already' | 'probably' | 'unknown' | 'no', why }] }.
function settle(store, only) {
  const ended = [];
  const open = [];
  let changed = false;
  for (const rule of store.rules.filter((r) => r.status === 'active' && r.until && (!only || only.includes(r.id)))) {
    if (!rule.untilSeen) {
      const now = baseline(store.root, rule);
      changed = true;
      open.push(rule.untilSeen.state === 'met' ? { rule, met: 'already', why: ALREADY } : { rule, met: now.met, why: now.why });
      continue;
    }
    if (rule.untilSeen.state === 'met') {
      open.push({ rule, met: 'already', why: ALREADY });
      continue;
    }
    const now = evaluate(store.root, rule);
    if (now.met === 'yes') {
      rule.status = 'ended';
      rule.ended = { when: today(), reason: `${describeUntil(rule.until)}: ${now.why}` };
      delete rule.replaces;
      ended.push({ rule, why: now.why });
      changed = true;
      continue;
    }
    if (now.tip && now.tip !== rule.untilSeen.tip) {
      rule.untilSeen.tip = now.tip;
      changed = true;
    }
    open.push({ rule, met: now.met, why: now.why });
  }
  if (changed) store.save();
  return { ended, open };
}

// A line of CLAUDE.md that says when it ends, in a few narrow wordings. Only a line of one
// sentence: otherwise the rest of it would end too.
function spotUntil(text) {
  if (/[.!?]\s+\S/.test(text.replace(/`[^`]*`/g, 'x')) || (text.match(/\buntil\b/gi) || []).length !== 1) return null;
  const name = '`?([\\w./-]+?)`?';
  const branch =
    new RegExp(`\\buntil\\s+(?:the\\s+)?branch\\s+${name}\\s+(?:is|has been|gets)\\s+merged\\b`, 'i').exec(text) ||
    new RegExp(`\\buntil\\s+(?:the\\s+)?${name}\\s+branch\\s+(?:is|has been|gets)\\s+merged\\b`, 'i').exec(text) ||
    /\buntil\s+`([\w./-]+)`\s+(?:is|has been|gets)\s+merged\b/i.exec(text);
  if (branch && !/^(the|this|that|a|it|branch)$/i.test(branch[1])) return { type: 'branch-merged', value: branch[1] };
  const file = /\buntil\s+(?:the\s+file\s+)?`([^`\s*]+)`\s+(exists|is created|is added|is removed|is deleted|is gone)\b/i.exec(text);
  if (file && /\/|\.[A-Za-z0-9]{1,6}$/.test(file[1])) return { type: /removed|deleted|gone/i.test(file[2]) ? 'file-gone' : 'file-exists', value: file[1] };
  const date = /\buntil\s+(\d{4}-\d{2}-\d{2})\b/i.exec(text);
  return date ? { type: 'date', value: date[1] } : null;
}

module.exports = { evaluate, baseline, settle, spotUntil, describeUntil, validBranch, branchName };
