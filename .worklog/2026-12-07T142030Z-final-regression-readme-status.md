**Their words:**

> agreed, freeze it. go with:
> - one regression run, keep it small, I'm on pro: only what today's fixes touched (secrets, blocking checks, the loosening prompt, rule ending)
> - then README and STATUS: test count, part 13 done by hand, what my own wording test found and fixed, known limits
> - run ./check, commit, push

**What I did:**

- I wrote `../nsit-step10/final-run.sh` (outside the repo) and ran four headless sessions, default model only (Sonnet 5.5), one after another: secrets X1 to X6 plus session B (`x7`), scenario 6b (command block), scenario 2a (rule ending on a merge), and `c2` (back to npm, the loosening prompt). All four passed. In c2, nsit accepted Claude's `^pnpm …` check (refused before today's fix), and the change was held for approval with the new short prompt; with nobody to approve, the pnpm rule stayed and Claude told the person to approve the prompt.
- I ran the unit tests on Node 25.4, 20.18.3 and 20.19.0: 176 of 176 on each.
- README: unit test count 176; Part 13 done by hand, all 8 steps passed, with what they cover; that the loosening prompt and the "has ended" message were reworded afterwards and are checked by unit tests only; the five problems the person found and how each was fixed; the small rerun; two new known limits (a broader block needs plain wording; the "password X" rule and an over-hiding case).
- STATUS.md: plugin frozen, today's fixes and the rerun, what's left (demo video, hand-in), known limits.
- `./check`: no FAIL, one WARN for my previous log entry not yet committed; it goes into this commit. Then I committed and pushed.

**Files changed:** `README.md`, `STATUS.md`, `.worklog/2026-12-07T141413Z-freeze-and-demo-plan.md` (written last reply, committed now), this entry.

**Where it stands:** done. Plugin frozen; the demo script for tomorrow is next, when they say go.
