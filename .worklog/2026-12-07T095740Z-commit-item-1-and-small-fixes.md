**Their words:**

yes, commit and push, then go on with item 2

**What I did:**

- I committed item 1 (the plain-words summary in rules.json, CLAUDE.md authors from git) with the work log entries, and pushed main the normal way: commit `9adcfc0`.
- Item 2, three small fixes, each with unit tests:
  - A copy writes only its destination. `cp`, `rsync`, `ln`, `install` and `scp` no longer count their sources as written, so `cp src/generated/categories.js /tmp/` is not blocked or counted (B2). Copying into the folder, `cp -t` into it, and `mv` out of it are still blocked. The CLAUDE.md guard uses the same rule.
  - The CLAUDE.md line leaves out "Why: …" when the rule's own sentence already gives that reason. The reason is still kept in rules.json.
  - An end condition is said plainly. After saving, `nsit` prints "ENDS BY ITSELF: r8 holds until branch redesign is merged, then it ends by itself … Tell the person this". Its listing says "ends by itself: until …", and the CLAUDE.md line says "Holds until branch redesign is merged." This is for the Haiku reply that wrongly said a freeze would not end by itself. Not checked with a model yet.
- `node --test`: 165 of 165 on Node 25.4, 20.18.3 and 20.19.0. I updated DESIGN.md (break detection, the list of small fixes) and the README test count. `./check`: all good.
- Item 2 is not committed: they asked only for item 1 to be committed.

**Files changed:** solution/lib/checks.js, solution/lib/decide.js, solution/lib/section.js, solution/lib/cli.js, solution/test/block.test.js, solution/test/readable.test.js, DESIGN.md, README.md, this entry.

**Where it stands:** Item 2 done, not committed. Next: item 3, the secrets runs, headless.
