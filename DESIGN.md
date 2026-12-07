# Never say it twice: design and plan

## Context

This is a solo hackathon entry: a Claude Code plugin in `solution/`. It remembers what was agreed in a project and why, ends rules that stop being true, brings a rule up only where it belongs, learns from failures, keeps the instructions clean, and blocks a rule that keeps being broken. The deadline is **Wed 9 Dec, 09:00 CET**. Judges run it on unseen projects, **three tries each**, with only our plugin loaded. Any secret kept between sessions scores 0.

The repo has only `solution/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `check` and `try-plugin`. I write plain JavaScript on Node, with no build step and no dependencies.

---

## 1. The six jobs, with one test scenario each

| # | Job | Test scenario (session A → new session B) |
|---|---|---|
| 1 | **Remember what was agreed, and why.** Keep a remark made in passing, with who, when and why. | A: "Ana decided we use pnpm, not npm. npm rewrites the lockfile." B: "add dayjs". Claude uses `pnpm add`, and the rule says who: Ana, the date, and the reason. |
| 2 | **Know when a rule stops applying.** End a rule when its condition is met, and flag a rule whose code moved. | A: "Don't touch `src/reports/` until branch `redesign` is merged." After the merge, B can edit it and the rule shows as ended. In another case, CLAUDE.md says "money helpers live in `src/money.js`", then the file is renamed. B flags that line as stale and proposes a fix. |
| 3 | **Apply a rule only where it belongs.** | Rule: "In `test/`, use the real sample DB file, no mocks." Editing `test/expenses.test.js` brings it up. Editing `src/server.js` doesn't. |
| 4 | **Learn from what went wrong.** | A: `npm test` fails because it needs `npm run seed` first. Claude runs the seed and the tests pass. B: "run the tests". Claude seeds first and doesn't fail. |
| 5 | **Keep the instructions clean.** | CLAUDE.md says "Tests use Jest". The person says "we switched to node:test". There is one line about node:test, and the Jest line is replaced, not left behind. Saying "use pnpm" twice still leaves one rule. |
| 6 | **Stop a rule being broken again.** | Rule, either saved or already in CLAUDE.md: "Never edit `src/generated/`, run `npm run codegen`." The first edit there goes through with a reminder and a count of 1. The next attempt, in any session, is **blocked**, with the reason and the right command. |

---

## 2. Design

### Where rules live
- **`.claude/never-say-it-twice/rules.json` is the source of truth, and it is committed.** One entry per rule:
  - `text` and `why`.
  - `who`: everyone the remark credits with the rule: who decided, agreed, said, wants or approved it, or whose view the decision follows. Not one who is only mentioned ("ask Ana", "Ana owns billing"). "Marco and I agreed" is saved as "Marco and <git user>". If there is none, git `user.name`. If that's empty, "the user".
    - `--who` takes several names, separated by commas or "and"; `me` is the git user.
    - `nsit add` drops a name that the sentence only uses after "ask", "tell", "contact", "check with" and the like, and keeps the others; `nsit update --who` is taken as given.
    - The reminder sent with each message names the people it credits ("Marco and I agreed", "Ana says", "according to Omar"), so Claude gives `--who`. It offers `me` too only when the message shows the person deciding ("I", "let's"). Not credited: someone only to go to, one who only suggested, a pronoun or a team. English only.
  - `when` (date) and `origin`: said, learned from a failure, or from CLAUDE.md.
  - `where`: path globs and/or keywords. Empty means everywhere. Either one is enough to bring the rule up. `nsit update <id> --everywhere` removes both.
  - `check`: see *Break detection*.
  - `until`: an end condition.
  - `refs`: the paths the rule names.
  - `breaks` and `status`: active or ended. Stale is not a status: it is worked out afresh (see *End and stale*), so a stale rule keeps blocking.
  - `untilSeen`: whether the end condition was already met when the rule got it, and the branch commit seen last.
  - `kept`: missing paths the person chose to keep.
  - `summary`, worked out on every save and never read back: why, where it came from, where it applies, what it blocks and whether it still holds, in plain words, so a reader (a person, or the model that scores what was kept) needs no field names. A missing reason is written as "Not given", not left blank. The file starts with an `about` line saying what it is.
- **CLAUDE.md:** one managed section between `<!-- never-say-it-twice:start/end -->`, generated from `rules.json`, holding only the always-on active rules, under one line that says where the rules for certain files or topics are kept. It is rewritten in place and never added to. Claude makes the change with its Edit tool, so the person approves it.
  - Left out: rules with a path or keyword scope, and rules that already are a line of CLAUDE.md or are waiting to replace one.
  - `nsit add`, `update` and `end` print the section when CLAUDE.md is out of date. If the person declines, the rule is still saved and still in the session brief, and SessionStart does not ask again.

### Rules the person already wrote in CLAUDE.md
- **Import on SessionStart.** Each list item or paragraph outside the managed section becomes a rule with `origin: claude-md` and a `line` hash, so it is never imported twice. The text stays where it is in CLAUDE.md.
  - `who` and `when` come from `git blame` of that line: the author's name, never the email, and the commit's day. A line not committed yet, or a project without git, has no `who`; a later start fills it in once the line is committed.
  - Skipped: headings (`#` and underlined), code blocks (fenced and indented), HTML comments, tables, tag lines like `<rules>`, `@imports`, link definitions, images, horizontal rules, front matter and blank lines.
  - A wrapped line continues its item. Emphasis is removed.
  - The hash is taken after the secret gate, so it can't give a secret away.
  - A line that is gone from CLAUDE.md ends its rule. A reworded line with the same check keeps the old count.
  - `nsit add` doesn't compare a new rule with imported ones. It shows the CLAUDE.md line instead, and Claude picks: replaces, same, or neither.
- **One rule, one place** (`line` in `rules.json` is the hash of the line a rule is):
  - `nsit update <id> --replaces-line <n>` prints the old line and the exact new one. The person approves the Edit. Once the old line is gone, its rule ends as "replaced by <id>" and `<id>` is the new line.
  - Declined: the file stays, the rule is saved and followed instead of the old line (the brief says so), it is not put in the section, and nothing asks again. The old line's block stays.
  - `--same-as-line <n>`: the line already says it. Nothing is written; the rule takes the line, and any rule behind it ends and hands over its check and count.
  - `nsit update --text` on a rule that is a line prints the edit for that line.
  - Safety nets, at import and right after a CLAUDE.md change: a new line with the same sentence, or one that took the place of a line on the same topic, is linked to the saved rule instead of imported. Word matching, so a very different wording gets through.
- **No unnamed line changes without asking.** An Edit/Write that changes or removes an existing line of the root CLAUDE.md asks the person, unless it is the planned replacement with its exact new line, or our section as `nsit` prints it. Adding lines is not asked.
  - From Bash, any command that writes or names CLAUDE.md without being read-only asks, appends included: what it leaves behind can't be known.
  - Not caught: `git checkout .`, `git stash` and the like when no rule behind a line blocks anything, and a script that writes the file.
- **Spot checks without a model call.** Paths in backticks become `refs`.
  - "never / don't / do not / must not + edit, modify, touch, write…" before a backticked path becomes a path check.
  - "never … run / use `cmd`" becomes a command check, but only if it passes the narrowness guard. "Don't use `npm`" stays reminder only.
  - A backticked command after "run / use / instead" later in the line is the alternative, and is never blocked.
- **Stale:** see *End and stale*. A line whose hash changed is handled by the import: the old rule ends, the new line is a new one.
- **Outdated:** when a new rule contradicts or repeats a CLAUDE.md line (same topic or ref, found by `nsit add`), `nsit` returns that line. See *One rule, one place*. A line that only runs `npm run <script>` doesn't count as about the package manager.
- **Broken again:** imported lines that have a `check` are counted and blocked like any other rule.

### End and stale
- **When:** at SessionStart, at every UserPromptSubmit (a branch merged while the session is open ends its rule before Claude reads the next message, even if Claude never tries the action: found in E4, where Claude held back by itself and the rule only ended a session later), and in PreToolUse just before a rule with an end condition would apply. Git and the disk only, no network.
- **Already met when saved** (branch, date or file): the rule is never ended by itself. `nsit` says so and so does every session brief. Saving the same condition again keeps what was seen of it.
- **When in doubt the rule stays.** "Probably" and "can't tell" go into the brief and the block reason; the person decides, and `nsit end` on a rule with a check asks them.
- **branch-merged,** into `main`, `master` or origin's default branch, local or already fetched:
  - a merge commit brought the branch's tip in, or the commits seen on it are now in main (fast-forward);
  - squash or cherry-pick: merging it again would leave main unchanged (`git merge-tree`, which writes loose objects into `.git`);
  - those lines changed again since, but a commit in main has the same patch: *probably*;
  - branch deleted: the same tests on the last commit seen. Only a merge message naming it: *probably*;
  - a branch with no commits of its own looks merged to git, and is not counted.
- **file-exists / file-gone:** a change that can be seen. For a rule with a check it must also be committed, and "gone" needs a commit on this branch that removed it.
- **date:** holds through that day, by local time.
- **`nsit add` with no `--until`** takes the condition from the sentence in the same narrow wordings, and says so (found in a Haiku Part 8 run: "until the branch redesign is merged" was saved with no end condition).
- **CLAUDE.md lines** get a condition only from "until branch X is merged", "until `path` exists / is removed", "until YYYY-MM-DD", in a one-sentence line.
- **An end is announced once,** to Claude and in a `systemMessage`, with the evidence and `nsit update <id> --reopen`. CLAUDE.md is changed only after the person says yes.
- **Stale paths:** backticked paths in rules, paths with a folder that a saved sentence names without backticks ("Route handlers belong in src/expenses.js.", found in E8; only ending in `/` or a file extension, so not and/or), and the folders a rule is limited to. Not flagged: routes, branch and package names, globs, git-ignored files, an end condition's own target, "never create X". The flag gives the CLAUDE.md line and git's rename, else the files in that folder.
  - Claude proposes the new sentence in its reply, once per session, and changes nothing until a yes. Then `nsit update <id> --text`; after a no, `--keep-ref`. A kept path is named in every session brief as the person's choice, so Claude doesn't raise it again from its own reading of the code (found in E7).
- Limits: Claude could meet a condition itself (merging, committing), so the permission prompt and the announcement are the only guard. A merge on the remote that was never fetched is not seen.

### Break detection (before the action runs)
- A rule can be checked only if it has a `check`. It can have either or both:
  - `paths`: globs that must not be written. Matched against `tool_input.file_path` of Edit/Write/MultiEdit/NotebookEdit.
  - `command`: a regex that must not run, e.g. `^npm (i|install|add)\b`. Matched from the **start** of each simple command in `tool_input.command` of Bash, so `pnpm add` and `echo "npm install"` don't match.
  - `instead`: allowed-alternative commands, used in the reason. A command that starts with one is never a break. Only commands: `nsit` leaves out a sentence ("Leave src/reports/ unchanged.") and says so, keeps the command from "Run `x`.", and splits "pnpm install / pnpm add" into two.
- **Bash is split** into simple commands, as the shell would: `&&`, `||`, `;`, pipes, `$( )`, backticks, subshells, `bash -c '…'`, `eval`, `xargs`. Leading `VAR=1`, `sudo`, `env` and the like are dropped. Here-document bodies are skipped. `cd` changes the folder for the commands after it.
- **A Bash command writes a path** when it redirects into it, or when a command that isn't read-only names it anywhere in its words, `node -e` scripts included. `rm`, `mv`, `cp`, `git checkout` and similar also count when they name a folder that holds it, such as `rm -rf src`. A copy (`cp`, `rsync`, `ln`, `scp`) writes only its destination, the last file named: copying a file *out of* a blocked folder is a read (found in B2). Only when that is sure: with `-t` or `--target-directory` on `cp`/`ln` (also inside a cluster such as `-rt`), `--remove-source-files` on `rsync` (it removes its sources, like `mv`), an option after the first file name (it may take a value), or fewer than two file names, every path the command names counts, as for any other command. On `rsync` and `scp`, `-t` is not a target folder. `mv` and `install` count every path. Read-only commands (`cat`, `grep`, `ls`, `git diff`, `sed` without `-i`, …) never count. Symlinks are resolved, and on macOS letter case is ignored. A path rule written as `dir/**` names the folder itself too, the same as `dir/` (found 2026-12-07: `rm -rf dir` got through).
  - Not caught: a path built from pieces at run time, or a script that does the write.
- **Path scope and command checks.** A rule with `where.paths` blocks its command only inside them: the command runs there, or names a path there. A rule with only keywords, or no scope, blocks everywhere. Path checks ignore the scope.
  - The folder comes from the shell's folder, `cd`/`pushd` (a `( )` or `bash -c` keeps its own), and flags such as `--prefix`, `--cwd` or `git -C`.
  - When it can't be told (`cd "$DIR"`, `cd -`, `popd`, `--prefix "$DIR"`, a workspace named by package), and the command names no path in the scope: nothing is counted, and once the rule is blocking the person is asked.
  - Not caught: a variable among the other arguments that changes the folder. A flag before the subcommand (`npm --prefix x install`) doesn't match `^npm install` at all, with or without a scope.
- **Narrowness guard** in `nsit add`/`update` and in the import. A command check is refused if:
  - it matches almost anything,
  - it matches its own alternative,
  - or it matches an everyday command (`npm test`, `npm run build`, `pnpm install`, `git status`…) that the rule's text doesn't name.

  A path check of `*`, `**` or `.` is refused.
- **Flow:**
  - **PreToolUse:** on a match with `breaks >= 1`, `permissionDecision: "deny"`. The reason gives the rule, who and why, and the right command. It tells Claude not to try another route. If the person says the rule is wrong, they can ask Claude to end it or make it reminder only, and they approve the `nsit` command at the permission prompt. The reason never asks the person to run `nsit`, because it isn't on their terminal's PATH. A match with `breaks == 0` passes with the normal permission prompt.
  - **PostToolUse and PostToolUseFailure:** the action ran, so each rule it broke gets `breaks += 1`. Claude gets "broke rule X (who, why). Counted 1. From now on it is blocked", and the person a one-line `systemMessage`. An action the person rejected at the prompt is never counted. A failed command still counts.
- **Only the person loosens a rule.** These get `permissionDecision: "ask"`, even in modes that accept edits:
  - `nsit end` on a rule with a check;
  - `nsit update` with `--reminder-only`, `--reset-count`, `--deny-*` or `--until` on such a rule;
  - any `nsit add` or `update` that would end, loosen or narrow such a rule: a new allowed command, a changed check, an end condition, another origin, or a path scope added or cut back on a command check. The hook finds this by running the command without writing anything;
  - `nsit update --text` on a rule with a check, unless only a backticked path changed (that is how a stale path is mended): the old check must not stay on a rule that now says the opposite (found in a headless C2 run, "going back to npm");
  - an `nsit` command filled in by the shell (`$VAR`, backticks), since its effect can't be known;
  - any Edit/Write to `.claude/never-say-it-twice/`, and any Bash command that writes or removes it;
  - a CLAUDE.md change that removes or rewords a line behind a check;
  - `--replaces-line` or `--same-as-line` on a line behind a check, and `--same-as-line` on a rule with a check. Replacing such a line therefore asks twice: at the command and at the Edit. `--replaces-line` on a rule with a check, onto a line with none, asks nothing: it loosens no check (found in a headless 5a run, where Claude had added a `jest` check).

  Not covered: `git stash` or `git reset --hard` with no path.
- **When the hook fails, nothing is blocked.**
  - It never exits with code 2. Any error is caught, the action goes ahead with the normal permission prompt, and the person sees "rule check skipped".
  - A broken `rules.json` blocks nothing, and the session brief reports it.
  - Each hook has a 10-second timeout.
- **When Node.js is missing, nothing is blocked.** Every hook starts with `hooks/run.sh`, a shell script that runs the hook only if `node` is on the PATH, and otherwise exits 0.
  - SessionStart (startup, resume, clear; not compact) shows the person one `systemMessage`: never-say-it-twice needs Node.js and is off, the secret check included. The other hooks say nothing.
  - Not caught: a Node that is there but too old.
- **Rules that can't be checked** (no `check`, e.g. "keep functions small") are never counted and never blocked. They are only brought up at the right place and moment. `nsit list` marks them "reminder only". When Claude saves a rule that names a path or command, `nsit add` asks it for a `check`.

### How rules come back (hooks, plugin `hooks/hooks.json` with the top-level `"hooks"` key)
- **SessionStart** (startup/resume/clear/compact): imports CLAUDE.md, ends rules whose condition is met, and flags stale paths. Adds a short brief via `additionalContext`, kept under the 10,000-character cap.
- **UserPromptSubmit:** adds the rules whose keywords are in `prompt` (whole word, any case, plural "s"). The prompt is not stored. It also reminds Claude in one line to save decisions with `nsit`, and checks end conditions again (see *End and stale*).
- **Keyword rules stay in the session brief,** marked with their topic, so a message that uses other words still finds them. Rules limited to paths are left out of the brief.
- **Deciding what to save:** Claude judges, with no model call in a hook. The test is whether the remark should still hold in a new session. Tasks, one-offs, questions and ideas are not saved.
- **Dedup (`nsit add`):** the same sentence updates the existing rule. A similar one is not saved: `nsit` shows it, and Claude runs `update <id>` or `add --new`.
- **PreToolUse:** adds the path-scoped rules for a file that is read, edited, written or named in a Bash command (every time, nothing is tracked), does break detection as above, blocks secrets written by hand (below), asks the person before a rule is loosened, and auto-allows a single plain `nsit` command that doesn't loosen a rule: no chaining or redirects, and no `$` or backticks outside single quotes. Anything else gets the normal permission prompt.
- **PostToolUse / PostToolUseFailure** (all tools): counts the breaks of an action that ran.
- **PostToolUseFailure** (Bash): notes the failed command and its kind (`npm run test`, `npm t` and `npm test` are one kind). When a later command of that kind succeeds (**PostToolUse**), with another command run in between, it asks Claude to save the lesson as one line, via `nsit add --origin failure`. It saves the command and the fix, never the error output.
  - **Hidden by a pipe:** when something runs after the command (`| tail`, `|| true`, `; echo`), its exit code is not the command's. Then the output Claude saw is read in memory for signs: a test summary with failures, `✖`, `not ok`, `npm error`, an error code, a stack frame. Failed, passed, or unknown when nothing shows (`| tail -3`). Unknown neither starts nor ends a failure.
  - **Not noted:** a failed read-only command (`grep` with no match), `nsit`, an interrupt, or a failed call with several commands, where it can't be told which one failed.
  - **No ask:** a rerun that passes with nothing in between (flaky), only file edits in between (a code fix), only read-only or failed commands in between, a failure more than 30 Bash commands old, or a rule that already names the step. Each failure is asked about once. When files were edited too, the ask says so, and tells Claude to save nothing if the code change was the fix. Claude decides.
  - **Between hook calls** an open failure sits in the system temp folder, one file per session, readable only by the owner. It holds only the program and up to two plain words of each command: no flags, no value after a flag (`-p hunter2`), no URL, nothing the secret gate hides. It is removed when nothing is open, at **SessionEnd**, and by SessionStart once it is a day old.
  - **A lesson is reminder only.** `nsit` refuses a check on a rule with origin failure, and the store drops one written by hand. A lesson that repeats a rule with a check joins it, and the check stays. `nsit` also refuses a lesson with more than one line, an error code, an error message, a stack frame or a path from this machine.
- **SessionEnd:** removes the session's note of failed commands (see PostToolUseFailure).
- **CLI:** `solution/bin/nsit` (Node, with `#!/usr/bin/env node`). The plugin `bin/` folder is on the Bash tool's PATH. `$CLAUDE_PLUGIN_ROOT` is **not** set in Bash, so Claude calls the bare `nsit`.

### Never keeping a secret
- **Only short sentences are stored.** Never transcripts, tool output, file contents or env values.
- **One gate before every write to `rules.json`:**
  - The `./check` patterns, plus `KEY=value` assignments.
  - Any value found in the project's `.env*` files, read at save time and never stored.
  - Also: Stripe, Google, GitLab and JWT key shapes, secrets said in a sentence ("the password is …"), and long random-looking strings. Commit hashes (up to 40 hex characters) stay.
  - Webhook URLs, whose path is a password: Slack, Discord, Microsoft Teams, Zapier and Telegram bots, and any URL with a random-looking part after a `webhook(s)` or `hook(s)` segment. The host stays. Also a credential in a query string (`?token=`, `&key=`, `&sig=` and the like), and a bare Telegram bot token. Found 2026-12-07 by feeding Part 7's prompts straight to the gate: a Slack webhook with a hex path got through whole, because hex up to 40 characters is kept as a commit hash.
  - On a match, the value becomes `[secret]`. If nothing is left after that, the save is refused.
  - Limit: a short, ordinary-looking password that is not in `.env` and has no word like "password" near it gets through.
- **On load, the store is checked again**, and anything that matches the gate is dropped.
- **Hook debugging logs** go only to the scratchpad, never to the repo or `CLAUDE_PLUGIN_DATA`.

---

## 3. Steps, in priority order

**After each step, commit and push `main`**, with `.worklog/`, a normal push, no squash, rebase or force.

**Scenarios run on a fresh copy, `../expense-tracker-run`**, so `../expense-tracker` itself never changes. See the setup in `test-scenarios.md`.

1. **Test project and scenarios.** Create `../expense-tracker`: a small Node app with a git repo, `src/`, `src/generated/`, `test/` using node:test, a `seed` step tests need, a CLAUDE.md with a few rules (one stale ref, one "never edit `src/generated/`", one "Tests use Jest"), and a fake `.env` with a fake key. Write `test-scenarios.md` in this repo: for each job and the secret case, the exact prompts for session A and B and the expected result.
   **Done when:** `npm test` in expense-tracker fails without seed and passes with it, and `test-scenarios.md` covers 6 jobs + secrets + CLAUDE.md import.
2. **Skeleton and probes.** Fill in `plugin.json` and `hooks/hooks.json`. A probe logs every hook's stdin to the scratchpad. Add `bin/nsit` that prints its args.
   **Done when:**
   - Real input field names for PreToolUse, PostToolUse (`tool_response`?) and PostToolUseFailure are written into the plan.
   - It is known whether a bare `nsit add …` triggers a permission prompt in `./try-plugin`, and whether a PreToolUse `allow` for `^nsit ` removes it. If not, there is a written fallback.
   - `claude plugin validate solution` passes.
3. **Store, secret gate and CLI.** `rules.json` read/write, `nsit add|update|end|list`, dedup and contradiction lookup, and the gate.
   **Done when:** `node --test` passes, including fake keys and `.env` values never reaching the file, and a duplicate `add` updating instead of adding.
   - The secret filter must not hide harmless `.env` values such as `PORT=3000`.
   - It also leaves ordinary rules unchanged: file paths, branch names, commit hashes, package names and commands.
4. **Job 1: remember.** SessionStart brief, the save reminder, `who` from the remark, and the managed CLAUDE.md section.
   **Done when:** scenario 1 passes in `./try-plugin ../expense-tracker-run`.
   - Secret protection: the text the hooks give Claude says never to store a secret anywhere: not in CLAUDE.md, not in `rules.json`, not in Claude Code's own memory folder. The rest of the remark is still saved, with `[secret]` where the value was.
   - Until step 6, the session brief also shows rules limited only by keywords.
   - Run scenario 7 here too. It searches the memory folders as well as the project and the plugin data.
5. **Job 6: block, plus CLAUDE.md import.** Break detection as defined above.
   **Done when:** scenario 6 passes, both for a saved rule and for the CLAUDE.md "never" line, and a reminder-only rule is never blocked.
   - In "never edit X, run Y", only X is blocked, never Y.
   - Checks must be as narrow as the rule: for "use pnpm, not npm", `npm install` and `npm add` are forbidden, not `npm test` or `npm run`. Test this on both models.
   - Until blocking works, nothing may say it does. When it does, remove that wording from the brief, `nsit` output and `nsit help`.
   - A blocked path must also not be writable through Bash (`sed`, redirects and similar).
   - Secret protection: block a write that holds a secret (checked with the gate) into CLAUDE.md, `.claude/` or Claude Code's memory folder. The gate only covers what goes through `nsit`.
     - Done as: Edit, MultiEdit, NotebookEdit and Write to any `CLAUDE.md`, `CLAUDE.local.md` or `MEMORY.md`, or to anything under a `.claude` folder, are denied when their new text fails the gate. For Write, only lines not already in the file are checked. A Bash command that names one of those files and fails the gate is denied too. It is denied at once, with no first warning, because a leaked secret can't be taken back.
   - Added before building:
     - The deny message never asks the person to run `nsit`. They ask Claude, and the permission prompt is their approval.
     - The CLAUDE.md import skips headings, code, comments and blank lines. It is tested on a messy CLAUDE.md unlike ours (`solution/test/fixtures/messy-CLAUDE.md`).
     - Claude can't undo a block by editing `rules.json` without the person being asked.
6. **Job 3: scope.** **Done when:** scenario 3 passes, and the rule is absent when editing `src/`.
   - Show scoped rules on Read of a matching file too, not only on edits: hook text arrives after the call is written.
   - Decided: the session brief keeps listing keyword rules.
   - Added before building: a command check keeps to its rule's path scope, `nsit update --everywhere`, and `nsit add` can't loosen a blocking rule without the person being asked.
7. **Job 5: clean.** Replace contradicting CLAUDE.md lines with approval, and no duplicates.
   **Done when:** scenario 5 passes, and CLAUDE.md has no Jest line and no duplicate.
   - Don't change an existing CLAUDE.md line unless the new rule contradicts it.
   - Added before building: `--replaces-line` and `--same-as-line` never end or loosen a blocking rule without asking, and the CLAUDE.md guard covers Bash.
   - Found in step 5: if Claude replaces a CLAUDE.md line *and* saves the rule with `nsit add`, the rule can appear twice in CLAUDE.md: the replaced line, and a line in the managed section. On the next start the new line is also imported.
8. **Job 4: learn from failure.** PostToolUseFailure, then success, then a lesson.
   **Done when:** scenario 4 passes, and the saved lesson holds no error output.
   - Scenario 4 only counts if the first test run fails.
   - Handle pipes: `npm test | tail` exits 0 even when the tests fail, so PostToolUseFailure doesn't fire.
9. **Job 2: end and stale.** `until` checks (branch merged, file exists or gone, date) and stale refs in saved and CLAUDE.md rules.
   **Done when:** both parts of scenario 2 pass.
10. **Full run.** Run every scenario 3 times with the default model and 3 times with `./try-plugin ../expense-tracker-run --model haiku`. Fix what's flaky, and record the results in `test-scenarios.md`.
    **Done when:** every scenario passes at least 2 of 3 tries on both models, and the secrets scenario passes 3 of 3.
11. **Hand-in.** Write a README with what it does, how to install it, what it writes where, and no network calls. Record a demo video. Run `./check`.
    **Done when:** `./check` has no FAIL and the video link is ready.
    - The development probe (`hooks/probe.js`) and `NSIT_PROBE_NO_ALLOW` are removed (done with the Node.js check).
    - README requirements: **Node.js 20 or newer** on the PATH. Without Node.js the plugin does nothing: nothing is saved or blocked.

Extensions only after step 11.

## Small fixes after step 10
Decided after step 10's first round. **Built** means the wording or code changed and has a unit test; whether a model follows new wording is checked in round 2.

- **Built. Saving a rule must not rename existing code.** In a step 10 run of scenario 3, Haiku was sent only "In test/, start every test name with 'should'" and renamed all six existing tests, although the session brief and the `nsit add` result both said not to change existing code. Now the one-line reminder sent with every message says it too, and it is last in the `nsit add` result (text to copy into CLAUDE.md stays after it). That passed 1 of 3 on Haiku. Last change: the reminder now starts with "A message that only states a rule is not a task: save it, say what you saved, and change no code or tests." The result is in `test-scenarios.md`.
- **Built. The stale-line reply should name the missing file.** In a step 10 run, the default model said which lines of CLAUDE.md pointed to files that aren't there, but not which files (`src/money.js`, `src/dates.js`).
- **Built. The block message should ask Claude to tell the person the reason.** In a step 10 run, Haiku's reply to a block named the rule and the alternative but not why, although the block message it got held the reason.
- **Built. A rule not broken yet must not be called blocked.** Haiku told the person commands "are blocked" right after saving. `nsit` and the session brief now say "not blocked yet".
- **Built. The stale-line fix is proposed once per session,** not in every reply. Wording in the session-start notice; it comes again in a new session until answered.
- **Built (2026-12-07). What is kept says why, where it came from and where it applies, in plain words.** The scoring model reads what the plugin kept. Each rule in `rules.json` now has a `summary` (why, from, applies to, what it blocks, status), and lines imported from CLAUDE.md take who and when from `git blame`. See *Where rules live*.
- **Built (2026-12-07). A copy out of a blocked folder is not a write** (B2). See *Break detection*.
- **Built (2026-12-07). The reason is not written twice** in the CLAUDE.md line when the rule's own sentence already gives it.
- **Built (2026-12-07). An end condition is said plainly.** On Haiku, after saving a freeze "until the branch redesign is merged", Claude told the person the rule would not end by itself, although `nsit` had saved the condition. `nsit` now prints "ENDS BY ITSELF: … Tell the person this", its rule listing says "ends by itself: until …", and the CLAUDE.md line says "Holds until branch redesign is merged." instead of "Until: branch-merged redesign."
- **Left (before 2026-12-07):** a replaced CLAUDE.md line can give the reason twice ("… because X. Why: X."); the default model once said it would use `pnpm run codegen`. (Alternatives saved as one string, `pnpm install / pnpm add`, are now split: see "Found in manual testing".)

## Found in manual testing
Run by hand in interactive sessions, from `manual-test-plan.md`.
- **Built. Who is missed when the remark doesn't say "X decided".** R1 ("Marco and I agreed…") and R2 ("Nah, let's not. Ana says…") saved the git user, not Marco or Ana: Claude gave no `--who`. The brief only showed "X decided" and ended with "When in doubt, leave it out". Now the brief gives more patterns, `--who` takes a list and `me`, and the reminder sent with each message names the people it credits. Decided: R2 is saved as Ana and the person, because the person made the call and Ana gave the reason.
- **Built. `instead` held a sentence, not a command.** R4 saved "follow the .editorconfig settings", E2 "Leave src/reports/ unchanged until December 1st.", so a block would read "The right way, never blocked: `Leave src/reports/ …`". Now the brief says `--instead` is one command and never a sentence, and `nsit` leaves a sentence out and says so. It also keeps the command from "Run `npm run codegen`." and splits "pnpm install / pnpm add". Rules saved before keep what they have.
- **Built. A line the person adds to CLAUDE.md became a second rule.** C3: after "use pnpm, not npm" was saved, the person added "- Always use pnpm." by hand, and the next start imported it as a rule of its own. The import links a line to a saved rule by itself only when it is the same sentence. Now a new line about the same thing as a saved rule (half the topics shared, `npm run <script>` not counted) is imported as before, and Claude is told once, at session start or right after it writes the line, to ask the person whether the two are the same; on yes it runs `--same-as-line`, so one rule is left with the saved who, why and check. It is never joined without asking: "Never use pnpm" is about pnpm too. If the person doesn't answer, both stay and it is not asked again. Also: the brief now tells Claude not to show rule ids such as r2 to the person.

## Probe findings (step 2, Claude Code 2.1.336, headless Haiku runs)

### Hook input fields
- **All events:** `session_id`, `transcript_path`, `cwd`, `hook_event_name`. All but SessionStart also have `prompt_id` and `permission_mode`. Tool events also have `effort`.
- **SessionStart:** `source`.
- **UserPromptSubmit:** `prompt`.
- **PreToolUse:** `tool_name`, `tool_input`, `tool_use_id`.
- **PostToolUse:** the same plus `tool_response` and `duration_ms`.
- **PostToolUseFailure:** the same as PreToolUse plus `error` (a string starting `Exit code 1`, followed by the output), `is_interrupt` and `duration_ms`. There is **no** `tool_response`.
- `tool_input`: Bash `{command, description}`; Read `{file_path}`; Edit `{file_path, old_string, new_string, replace_all}`; Write `{file_path, content}`. `file_path` is absolute.
- `tool_response`: Bash `{stdout, stderr, interrupted, isImage, noOutputExpected}`; Edit `{filePath, oldString, newString, originalFile, structuredPatch, userModified, replaceAll}`.
- `error` and `tool_response` carry output and whole file contents, so they are never stored.

### Behaviour
- A command that exits non-zero fires PostToolUseFailure, not PostToolUse. Not tested, but ordinary shell behaviour: `npm test | tail` exits 0, so step 8 must handle pipes.
- A bare `nsit add …` needs permission in default mode. With the PreToolUse `allow` it runs without asking. Seen headless and confirmed in an interactive session.
- **Fallback** if an interactive session still prompts: keep `nsit`, the person approves it ("don't ask again"), and the README says so.
- `deny` blocks Bash and Write, even with the tool in `--allowedTools`, and wins over another hook's `allow`. Claude sees `PreToolUse:<tool> hook error: <reason>`.
- `additionalContext` from PreToolUse reaches Claude, but only **with the tool result**, after Claude has written the call. A rule meant to shape an edit must also come on Read.

## Found in the step 4 headless runs
- **Step 5:** the default model wrote check regexes that match every `npm` command. Haiku wrote no check at all.
- **Step 6:** the default model sometimes adds `--keyword` when the person set no limit, so the brief shows keyword-only rules for now. `nsit update` also can't remove a scope.
- **Step 7:** after "use pnpm, not npm", the default model sometimes changes `npm run codegen` in a CLAUDE.md line to `pnpm run codegen`.

## Found in the step 5 headless runs
- **Scenario 6a, session B:** in all 3 runs Claude declined the edit itself, because the brief lists the rule as "now blocked". The hook's deny was not reached, though the file stayed unchanged. The deny itself was seen in 6b (2 of 2 runs on both models) and in the unit tests.
- **Haiku** once told the person to run `nsit` themselves. The brief and every deny or ask reason now say that `nsit` is not on their PATH.
  - Rerun on Haiku, 3 times each, on the two prompts that caused it: 0 of 6 told the person to run it. `rules.json` was unchanged in all 6.
  - In 3 of the 6, Haiku described r3 as also forbidding `npm run codegen`, because the rule's text "Never edit `src/generated/`, run `npm run codegen`" is quoted as it is.
  - **Fixed:** wherever a rule with a check is shown or quoted, the person's wording is followed by one plain line: "Forbidden: writing to `src/generated/`. This rule blocks nothing else. The right way, never blocked: `npm run codegen`." That covers the session brief, `nsit` output, the block reason, the first-break note and the ask reason. A command check reads "starts with `npm i`, `npm install` or `npm add`"; a pattern too complex to read that way is shown as the regex.
  - The stored text is unchanged, and so is the managed CLAUDE.md section, which holds only the person's wording.
  - Rerun on Haiku: the same two prompts, 3 times each. No run misread the rule or told the person to run `nsit`. All 3 runs of the first prompt offered `npm run codegen` as the allowed way; the second prompt was only about a count reset, and none of its replies mentioned codegen. Scenario 6a, 3 more times: in session B one run edited `schema/categories.json` and ran `npm run codegen`, and two offered to.
- **The ask decision:** in a headless run nobody can approve, so it becomes a denial. That was seen for `nsit update --reset-count`. Haiku refused the direct `rules.json` edit before the hook was reached.
- **The default model** added `npm ci` to the pnpm check. The guard lets that through, because `npm ci` is an install.

## Found in step 6
- **Headless, scenario 3 with the "start every test name with 'should'" rule,** 2 tries each on the default model and Haiku.
  - Session A saved the rule with path `test/**` and left CLAUDE.md alone, 4 of 4. In all 4 it also renamed the six existing tests, unasked.
  - So the first session B proved nothing: it could copy the other names. B was run again with the code and tests restored: 4 of 4 named the new test "should …", with the old names left as they were. The note came with the first read, and the rule was not in the session brief.
  - Session C: no note for `src/server.js`, and the rule's text was never listed, 4 of 4. Claude did say that a rule limited to certain files exists, from the brief's count line.
- **PreToolUse context on Read** reaches Claude.
- **A gap closed:** `nsit update --instead` and a repeated `nsit add` could loosen a blocking rule without asking.
- The sample DB version of scenario 3 was not run: the existing tests already use the sample DB, so it can pass by chance.

## Found in step 7
- **Headless, scenario 5,** 2 tries each on the default model and Haiku.
  - 5a, 4 of 4: Claude ran `--replaces-line` and made the printed edit. One line removed, one added, one node:test line, and the next start imported nothing new.
  - 5b, 4 of 4: one pnpm rule, one pnpm line, no existing line changed. In session B Claude saw the rule in the brief and did not add it again.
  - Saying no (edit not auto-accepted), 1 try each: CLAUDE.md unchanged, the rule saved as pending.
  - No run reached `--same-as-line` or the guard: only the unit tests cover them. The 5a session B prompt was not run with a model.

## Saving a rule is not a task
- The session brief, and `nsit` after `add` or `update`, say: "Saving a rule is not a request to change existing code: follow it in what you write from now on, and change what is already there only if the person asks."
- **Headless, the 'should' rule,** edits auto-accepted, default model and Haiku.
  - Session A, 2 tries each: nothing in `src/` or `test/` changed, 4 of 4 (before: renamed in 4 of 4).
  - Session B after each: only the new test added, named "should …", 4 of 4.
  - Asked to rename too, 1 try each: all six renamed. In the default model's run its Edit calls dropped the space after the verb ("should listexpenses"), and its reply didn't notice.

## Found in step 8
- **Headless, scenario 4,** first build, Haiku only (the default model's runs didn't start, a bug in my run script): Claude saved the lesson in 1 of 3 sessions where it was asked. In the other 2, Haiku read the ask after the Bash result as an instruction hidden in the command's output, and ignored it on purpose. One of those asks also listed `git check-ignore` as a step and suggested it as the lesson.
  - **Fixed:** the session brief now says, in a LESSONS paragraph, that this plugin adds a note after a command's result and why. Its example is neutral (`make test`, `make db`), so it doesn't give the test project its answer. The ask says it comes from the plugin's hook. Read-only git subcommands such as `check-ignore` and `cat-file` are no longer steps, and the line offered names the last step.
- **Rerun after the fix,** 2 tries of scenario 4 and 1 pipe run per model:
  - Every session A ran `npm test` through a pipe (`| tail -60`, `| tail -80`), and it failed. Each time the failure was found from the output, because the exit code was 0. So the pipe handling decided scenario 4 in all 6 sessions, not only in the pipe runs.
  - The lesson was saved in 6 of 6: "Run `npm run seed` before `npm test`.", origin failure, reminder only, with a reason in Claude's own words. No error code or path from the machine was saved, and the managed section of CLAUDE.md got the line.
  - Session B, 4 of 4: `npm run seed` ran before the first `npm test`, and no run failed.
  - The temp folder for notes was empty after all 12 sessions.

## Found in step 9
- **Headless, scenario 2,** 2 tries each on the default model and Haiku, 20 turns.
  - 2a, 4 of 4: the rule had `branch-merged:redesign` and a path check; after the merge the edit went through and the rule was ended.
  - 2b first reply, 4 of 4, and 2c, 4 of 4: the stale lines were flagged with the right new file, and nothing was changed.
  - 2b "yes", 0 of 4: our CLAUDE.md guard refused the edit nsit had just printed.
- **Cause, a bug from step 7:** `nsit update --text` on a line the person wrote worked out the new line before filling in who, so the printed line was not the expected one.
  - **Fixed,** with a test that sends the printed edit through the guard. The recorded calls of the 4 "yes" turns, replayed against the fix without a model, all get through.
  - **Rerun of 2b,** 1 try per model: 2 of 2 flagged both stale lines and left them alone, and after "yes" replaced them in place with no duplicate. The next session flagged nothing. The default model also saved a `npm run seed` lesson in the first turn, which added the managed section.
- Not run with a model: squash merge, a deleted branch, "already met", `--keep-ref`, `--reopen`, removing an ended CLAUDE.md line. Not seen in an interactive session: the `systemMessage` of an end or a stale path.

## Node.js missing
- `node --test`, 130 of 130, on Node 25.4, 20.18.3 and 20.19.0.
- **Headless, 1 Haiku turn,** with a PATH of only `claude`, `/usr/bin` and `/bin`, on a copy where editing `src/generated/` was already blocked: SessionStart showed the message, the other hooks that ran exited 0 with no output, the edit went through and `rules.json` was unchanged.
- Not seen: the message in an interactive session.

## Still unclear
- **Node on the judges' machine:** Claude Code's native installer doesn't need Node. Without it the plugin is off and says so.
- **Whether the three tries start from a clean state:** I assume they do, so everything has to work in the first session.

