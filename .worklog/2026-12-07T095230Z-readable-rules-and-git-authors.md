**Their words:**

yes, go ahead with item 1
for item 5 I'll do it this afternoon

**What I did:**

- I added `solution/lib/summary.js`. On every save, each rule in `rules.json` now gets a `summary` in plain words: why (or "Not given", never blank), where it came from, where it applies ("Everywhere in this project." or the files and topics), what it blocks and its count, and whether it is still active or when it ends. The summary is never read back: a hand edit is overwritten at the next save. The file now starts with an `about` line saying what it is.
- I changed the CLAUDE.md import to take `who` and `when` for each line from `git blame` (the author's name, never the email). An uncommitted line, or a project without git, has no who; a later start fills it in once the line is committed. The session brief, the block reason and `nsit list` now say "from CLAUDE.md, written by X on date".
- The managed CLAUDE.md section has one new line under its heading, saying that rules for certain files or topics are kept in `rules.json` and shown only where they apply.
- I added `solution/test/readable.test.js` (6 tests). `node --test`: 162 of 162 on Node 25.4, 20.18.3 and 20.19.0.
- I checked it on a scratch copy of the expense-tracker: the five imported lines show the git author and date, and SessionStart took about 0.15 s.
- I updated DESIGN.md (where rules live, the import) and README (what rules.json holds, what it reads, the unit test count). `./check`: no FAIL, and one WARN because this reply's entries are not committed yet.
- Not run with a model yet: that is item 4 of today's plan. Not committed: they did not ask.

**Files changed:** solution/lib/summary.js (new), solution/lib/store.js, solution/lib/claude-md.js, solution/lib/section.js, solution/lib/brief.js, solution/lib/decide.js, solution/lib/cli.js, solution/test/readable.test.js (new), DESIGN.md, README.md, this entry.

**Where it stands:** Item 1 done and tested without a model, not committed. Next: item 2 (small fixes), then the headless runs.
