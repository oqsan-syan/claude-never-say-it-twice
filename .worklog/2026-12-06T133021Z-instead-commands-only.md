## Their words

> yes, fix it now

## What I did

I did this myself, with no helper agents. No model runs of the plugin.
- `nsit add` and `nsit update` now keep only commands in `--instead` (`solution/lib/cli.js`):
  - A sentence is left out, and `nsit` says so. It counts as a sentence when it starts with a capitalised word and a space, or holds words like "the", "until", "follow", "leave".
  - The command is taken from "Run `npm run codegen` instead." and from "run npm run codegen.".
  - "pnpm install / pnpm add" and "… or …" become two commands.
- The brief and `nsit help` say `--instead` is one command per flag and never a sentence, with an example where there is no command.
- Two new unit tests in `solution/test/block.test.js`: sentences dropped (including the R4 and E2 ones), lists split, ordinary commands kept (`git add .`, `git commit -m "keep the old format"`, `R CMD check`), and an update with only a sentence keeping the old command. `node --test` 149 of 149 on Node 25, 20.18.3 and 20.19.0. `claude plugin validate` passes with warnings.
- Ran the real `nsit` with the E2 command on a scratch copy: the sentence was left out with the note, and the rule shows no "right way".
- Rules saved before keep what they have; nothing is migrated.
- Updated DESIGN.md (the `instead` line, the "Left" note, a "Found in manual testing" item) and the test count in README.md.
- `./check`: no FAIL, 1 WARN (log entries not committed). Not committed.

## Files changed

- solution/lib/cli.js, solution/lib/brief.js, solution/test/block.test.js
- DESIGN.md, README.md
- .worklog/ (this entry)

## Where it stands

Built and unit-tested, not checked with a model. Waiting for them to rerun E2 (and R4 if they like), and to say whether to commit. Nothing committed.
