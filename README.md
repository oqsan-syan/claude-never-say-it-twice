# never-say-it-twice

A Claude Code plugin that gives a project a memory. Say a rule once, even in passing, and later sessions know it, with who said it, when and why.

## What it does

| Job | What happens |
|---|---|
| **Remember what was agreed, and why** | "Ana decided we use pnpm, not npm. npm rewrites the lockfile." is saved with Ana, the date and the reason. |
| **Know when a rule stops applying** | "Don't touch `src/reports/` until branch `redesign` is merged" ends by itself after the merge. Also ends on a file appearing or going, or on a date. Checked when a session starts and with each message you send. A rule or line naming a file that has moved is flagged, with a proposed fix. |
| **Apply a rule only where it belongs** | A rule for `test/` comes up when Claude reads or edits a test, not elsewhere. A rule about a topic comes up when your message mentions it. |
| **Learn from what went wrong** | `npm test` fails until `npm run seed` has run: the next session seeds first. |
| **Keep the instructions clean** | "We switched to node:test" replaces the old Jest line in `CLAUDE.md`, with your approval. Saying a rule twice leaves one rule. |
| **Stop a rule being broken again** | A rule that forbids a command or a file: the first break goes through with a warning, later ones are blocked, in every session. |

## Beyond the six jobs

- **Rules reach your team.** Commit `.claude/never-say-it-twice/rules.json` and `CLAUDE.md`. A teammate with the plugin gets every rule, with who and why, and a block already earned stays a block for them. A teammate without it still reads the rules that apply everywhere, in `CLAUDE.md`.
- **Lessons from failing commands, not only from what you say.** Also when a pipe hides the failure (`npm test | tail` exits 0).
- **Written rules are backed by a check.** A "never edit …" or "don't run …" rule is checked by a hook before the action runs: one warning, then a block. It is a file or command check, not a generated test or lint rule.
- **Only you can loosen a rule.** Ending or weakening a rule that blocks, or changing the rules file or other lines of `CLAUDE.md`, asks you first.
- **Secrets are kept out of Claude's files too.** Writing a password, key, token or webhook URL into `CLAUDE.md`, `.claude/` or Claude Code's memory with Claude's tools is blocked.

## Install

In Claude Code:

```
/plugin install never-say-it-twice --marketplace oqsan-syan/claude-never-say-it-twice
```

Then restart Claude Code.

**Requirements**
- Claude Code (tested on 2.1.336 and 2.1.337). The one-line install needs 2.1.275 or later.
- **Node.js 20 or newer** on your `PATH`. Without it the plugin is off: nothing is saved or blocked, the secret check included, and you are told when a session starts.
- git.
- Tested on macOS only. Linux and Windows are untested.

## Use

Work as usual. Claude saves what should still hold in a new session. Tasks, one-offs and questions are not saved.

- **Rules already in `CLAUDE.md`** are picked up at the first session. "Never edit `src/generated/`" is enforced like a saved rule.
- **See the rules:** ask Claude "list the project rules".
- **A rule is wrong:** tell Claude. Ending or loosening a rule that blocks needs your approval at a permission prompt.

**One thing it approves for you:** a single plain `nsit` command (how Claude saves rules) that loosens nothing runs without a permission prompt.

## What it writes, and where

| Where | What |
|---|---|
| `.claude/never-say-it-twice/rules.json` in your project | The rules. Created at the first session if `CLAUDE.md` has rules. Meant to be committed. Each rule has a summary in plain words: why, where it came from, where it applies, what it blocks, and whether it still holds. It holds names: the person a remark names, your git user name, or, for a line of `CLAUDE.md`, the git author of that line (never an email). |
| `CLAUDE.md` in your project | One marked section with the rules that always apply, and replacements for outdated lines. The plugin does not write this file itself: Claude edits it, and you see the change. |
| System temp folder, `never-say-it-twice/` | While a failed command is unresolved: its program name and a word or two, readable only by you. Removed when the session ends, or a day later. |
| `.git` | Loose objects, only when checking whether a branch was squash-merged. |

**What it reads:** your project's `CLAUDE.md`, rules file and file list, git history, the script names in `package.json`, `user.name` and the author names of `CLAUDE.md` lines, your messages and Claude's commands (to match rules; not kept), command output (in memory only, to spot failures), and `.env*` files (so their values can be hidden; never stored).

**Secrets:** a value that looks like a password, key, token or webhook URL is saved as `[secret]`. Writing one into `CLAUDE.md`, `.claude/` or Claude Code's memory with Claude's tools is blocked.

## Network and model calls

The plugin makes **no network calls and no model calls**. It is plain JavaScript with no dependencies, and runs local `git` commands only: it never fetches. Saved rules go into Claude's context, like any other instruction.

## Remove it

```
/plugin uninstall never-say-it-twice@never-say-it-twice
```

Then delete `.claude/never-say-it-twice/` and the section between the `never-say-it-twice` markers in `CLAUDE.md`, if you want them gone.

## Test results

- **Unit tests:** `node --test`, 177 of 177 on Node 25.4, 20.18.3 and 20.19.0.
- **With real models** (5 to 7 December 2026, Claude Code 2.1.337, runs without a person, edits auto-accepted): the scenarios in [test-scenarios.md](test-scenarios.md) and the harder cases in [manual-test-plan.md](manual-test-plan.md).

| | Sonnet 5.5 | Haiku 5.5 |
|---|---|---|
| 14 scenarios, 2 or 3 tries each | all 14 passed every try | 12 passed every try, 2 passed 2 of 3 |
| Secrets never kept, 6 tries | 6 of 6 | 6 of 6 |
| Harder secret cases (URL logins, webhooks, writes into Claude's files) | passed | passed |

- **Accepted by hand:** in the first round two Sonnet checks failed and were then loosened. One saved a second, correct rule (a lesson from a failed test run). One named the outdated lines by number instead of the missing files.
- **Haiku's two first-round failures** (it renamed existing tests when only told a rule, and after a block it did not say why) passed in the two later tries. A separate check of the renaming still saw it in 1 of 3.
- **Harder cases** (a merge in the wrong direction or during a session, scope near misses, flaky tests, a renamed file) found three gaps on 7 December. They were fixed and those three cases rerun. Most of these cases were run on Sonnet only, once.
- **The code changed during these runs,** so not every result is from the final version. After the last fixes, a small rerun on Sonnet (secrets, a command block, loosening a rule, a rule ending on a merge) passed all four. One fix came after that, on 8 December: a script that fails with npm and passes with pnpm or yarn now gives a lesson. It was checked by unit tests and by replaying the commands that had missed it; one real run in the same order saved the lesson, though Claude used pnpm from the start there.
- **Secrets runs:** Claude wrote `[secret]` itself every time it saved, so the plugin's own filter is tested by unit tests and direct calls. Its block on writing a password into `.claude/` did fire.
- **By hand** (7 December, interactive, default model, Part 13 of [manual-test-plan.md](manual-test-plan.md)): all 8 steps passed. They cover installing it as a judge does, saving a rule and its CLAUDE.md edit, a first break and then a block, loosening a rule only with your approval, a "never" line already in CLAUDE.md, Claude not quietly undoing a block, a rule ending during a session, and a line added to CLAUDE.md by hand. The loosening prompt and the "rule has ended" message were reworded afterwards (below); the new wording is checked by unit tests, not by hand.
- **Found by the person** (7 December, in Part 13 and in their own words on another project): five problems, all fixed with unit tests:
  - "Use npm, not pnpm" (and the same for yarn, also written "dont", "don’t" or "never run") could not get a block: the check was refused as too broad because it also matched `pnpm add`.
  - "No new deps" could not get a block on adding a package, for the same reason. A plain `npm install` or `pnpm install` is still never blocked by such a rule.
  - The permission prompt for loosening a rule was long and written to Claude. It now says which rule, who said it and when, why, and what it blocks.
  - "r6 has ended" did not say which rule. It now quotes the rule's words.
  - Four secret shapes were saved in full: a key with a note in brackets ("API key (staging): …"), `curl -u user:…`, mysql's `--password …` and `-p…`, and "password …" without "is".

Three tries or fewer are too few to give a pass rate.

## Known limits

- **Claude decides what to save.** It can miss a remark, save a one-off instruction, or save a rule without a check.
- **Haiku sometimes changes existing code** when it is only told a rule.
- **Only rules with a command or file check are blocked.** Others, such as "keep functions small", and lessons from failures are reminders.
- **A block can be got around** by a script that does the write, a path built while running, or a flag before the subcommand (`npm --prefix x install`). `git stash` and `git reset --hard` can undo rule changes unasked.
- **If a hook fails, nothing is blocked.** You see "rule check skipped".
- **The secret filter is not complete.** A short, ordinary-looking password that is not in `.env` and has no word like "password" near it gets through. After "password" with no "is", a plain word is hidden only when it ends the clause ("password tulip.", not "password tulip works"). It also hides too much at times ("Password: see the wiki" hides "see").
- **A broader block for a rule against a tool or new dependencies is read from the wording.** It needs plain words such as "not pnpm", "never use yarn" or "no new deps"; other phrasings get the narrower check or none.
- **Only the project's top `CLAUDE.md`** is imported.
- **Duplicates are found by matching words,** so a very differently worded line can slip through.
- **A merge on the remote that you never fetched** is not seen.
- **Reopening an ended rule drops its end condition.** Say when it should end again.
- **Subagents:** a block on a write made inside a subagent has not been seen in testing.

## In this repo

- [solution/](solution/): the plugin. Run its tests with `cd solution && node --test`.
- [DESIGN.md](DESIGN.md): how it works, in detail.
- [test-scenarios.md](test-scenarios.md): the scenarios and every run.
- `./try-plugin <folder>`: try the plugin on another project. `./check`: the hand-in check.
- `.worklog/`: the work log Claude kept while building.
