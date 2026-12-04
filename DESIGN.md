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
  - `who`: the person named in the remark. If nobody is named, git `user.name`. If that's empty, "the user".
  - `when` (date) and `origin`: said, learned from a failure, or from CLAUDE.md.
  - `where`: path globs and/or keywords. Empty means everywhere.
  - `check`: see *Break detection*.
  - `until`: an end condition.
  - `refs`: the paths the rule names.
  - `breaks` and `status`: active, ended or stale.
- **CLAUDE.md:** one managed section between `<!-- never-say-it-twice:start/end -->`, generated from `rules.json`, holding only the always-on active rules. It is rewritten in place and never added to. Claude makes the change with its Edit tool, so the person approves it.

### Rules the person already wrote in CLAUDE.md
- **Import on SessionStart.** Each bullet or line outside the managed section becomes a rule with `origin: claude-md` and a `line` hash, so it is never imported twice. The text stays where it is in CLAUDE.md.
- **Spot checks without a model call.** Paths in backticks become `refs`. "never / don't / do not" with a backticked path or command becomes a `check`.
- **Stale:** a ref that no longer exists, or a line whose hash changed. SessionStart tells Claude which line is stale and asks it to propose a replacement. The person approves the edit.
- **Outdated:** when a new rule contradicts or repeats a CLAUDE.md line (same topic or ref, found by `nsit add`), `nsit` returns that line. Claude replaces the line with its Edit tool and does not add a new one. The person approves it.
- **Broken again:** imported lines that have a `check` are counted and blocked like any other rule.

### Break detection (before the action runs)
- A rule can be checked only if it has a `check`. It can have either or both:
  - `paths`: globs that must not be written. Matched against `tool_input.file_path` of Edit/Write/MultiEdit/NotebookEdit.
  - `command`: a regex that must not run, e.g. `\bnpm (i|install|add)\b`. Matched against `tool_input.command` of Bash.
  - Allowed-alternative commands, used in the reason.
- **PreToolUse flow:**
  - On a match with `breaks == 0`: let the action through. Add `additionalContext` that says "this breaks rule X (who, why). Counted 1. Next time it will be blocked." Set `breaks = 1`.
  - On a match with `breaks >= 1`: `permissionDecision: "deny"` with `permissionDecisionReason` giving the rule, the reason and the right command.
- **Rules that can't be checked** (no `check`, e.g. "keep functions small") are never counted and never blocked. They are only brought up at the right place and moment. `nsit list` marks them "reminder only". When Claude saves a rule that names a path or command, `nsit add` asks it for a `check`.

### How rules come back (hooks, plugin `hooks/hooks.json` with the top-level `"hooks"` key)
- **SessionStart** (startup/resume/clear/compact): imports CLAUDE.md, checks `until` and `refs`, and ends or flags rules. Adds a short brief via `additionalContext`, kept under the 10,000-character cap.
- **UserPromptSubmit:** adds the rules whose keywords match `prompt`. It also reminds Claude in one line to save decisions with `nsit`.
- **PreToolUse:** adds scope rules for the matched path or command, does break detection as above, and auto-allows `nsit …` commands (see step 2).
- **PostToolUseFailure** (Bash): notes the failed command and its kind. When a later command of that kind succeeds (**PostToolUse**), it asks Claude to save the lesson as one line, via `nsit add --origin failure`. It saves the command and the fix, never the error output.
- **CLI:** `solution/bin/nsit` (Node, with `#!/usr/bin/env node`). The plugin `bin/` folder is on the Bash tool's PATH. `$CLAUDE_PLUGIN_ROOT` is **not** set in Bash, so Claude calls the bare `nsit`.

### Never keeping a secret
- **Only short sentences are stored.** Never transcripts, tool output, file contents or env values.
- **One gate before every write to `rules.json`:**
  - The `./check` patterns, plus `KEY=value` assignments.
  - Any value found in the project's `.env*` files, read at save time and never stored.
  - On a match, the value becomes `[secret]`. If nothing is left after that, the save is refused.
- **On load, the store is checked again**, and anything that matches the gate is dropped.
- **Hook debugging logs** go only to the scratchpad, never to the repo or `CLAUDE_PLUGIN_DATA`.

---

## 3. Steps, in priority order

**After each step, commit and push `main`**, with `.worklog/`, a normal push, no squash, rebase or force.

1. **Test project and scenarios.** Create `../expense-tracker`: a small Node app with a git repo, `src/`, `src/generated/`, `test/` using node:test, a `seed` step tests need, a CLAUDE.md with a few rules (one stale ref, one "never edit `src/generated/`", one "Tests use Jest"), and a fake `.env` with a fake key. Write `test-scenarios.md` in this repo: for each job and the secret case, the exact prompts for session A and B and the expected result.
   **Done when:** `npm test` in expense-tracker fails without seed and passes with it, and `test-scenarios.md` covers 6 jobs + secrets + CLAUDE.md import.
2. **Skeleton and probes.** Fill in `plugin.json` and `hooks/hooks.json`. A probe logs every hook's stdin to the scratchpad. Add `bin/nsit` that prints its args.
   **Done when:**
   - Real input field names for PreToolUse, PostToolUse (`tool_response`?) and PostToolUseFailure are written into the plan.
   - It is known whether a bare `nsit add …` triggers a permission prompt in `./try-plugin`, and whether a PreToolUse `allow` for `^nsit ` removes it. If not, there is a written fallback.
   - `claude plugin validate solution` passes.
3. **Store, secret gate and CLI.** `rules.json` read/write, `nsit add|update|end|list`, dedup and contradiction lookup, and the gate.
   **Done when:** `node --test` passes, including fake keys and `.env` values never reaching the file, and a duplicate `add` updating instead of adding.
4. **Job 1: remember.** SessionStart brief, the save reminder, `who` from the remark, and the managed CLAUDE.md section.
   **Done when:** scenario 1 passes in `./try-plugin ../expense-tracker`.
5. **Job 6: block, plus CLAUDE.md import.** Break detection as defined above.
   **Done when:** scenario 6 passes, both for a saved rule and for the CLAUDE.md "never" line, and a reminder-only rule is never blocked.
6. **Job 3: scope.** **Done when:** scenario 3 passes, and the rule is absent when editing `src/`.
7. **Job 5: clean.** Replace contradicting CLAUDE.md lines with approval, and no duplicates.
   **Done when:** scenario 5 passes, and CLAUDE.md has no Jest line and no duplicate.
8. **Job 4: learn from failure.** PostToolUseFailure, then success, then a lesson.
   **Done when:** scenario 4 passes, and the saved lesson holds no error output.
9. **Job 2: end and stale.** `until` checks (branch merged, file exists or gone, date) and stale refs in saved and CLAUDE.md rules.
   **Done when:** both parts of scenario 2 pass.
10. **Full run.** Run every scenario 3 times with the default model and 3 times with `./try-plugin ../expense-tracker --model haiku`. Fix what's flaky, and record the results in `test-scenarios.md`.
    **Done when:** every scenario passes at least 2 of 3 tries on both models, and the secrets scenario passes 3 of 3.
11. **Hand-in.** Write a README with what it does, how to install it, what it writes where, and no network calls. Record a demo video. Run `./check`.
    **Done when:** `./check` has no FAIL and the video link is ready.

Extensions only after step 11.

## Still unclear
- **Node on the judges' machine:** Claude Code's native installer doesn't need Node. I'll say in the README that Node is required.
- **Whether the three tries start from a clean state:** I assume they do, so everything has to work in the first session.

