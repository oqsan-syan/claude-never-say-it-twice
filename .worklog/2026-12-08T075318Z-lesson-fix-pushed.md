**Their words:**

> yes fix it, but keep it tiny. only npm/pnpm/yarn running the same package.json script count as the same command, install/add/remove stay as they are. add the test, don't change existing tests. run all tests and your one real run. if everything passes: update the test count, commit and push with the work log entries, leave @demo-script.md  out. if anything else breaks, don't push, undo it and just add the Known limits line instead

**What I did:**

- I changed `solution/lib/lessons.js` so a `package.json` script that fails with one of npm, pnpm or yarn and passes with another counts as the same command; install, add and remove are left out. The lesson names the command that passed.
- I added one unit test and changed no existing test. 177 of 177 passed on Node 25.4, 20.18.3 and 20.19.0.
- One real run (Sonnet 5.5, headless, the order that had lost the lesson) saved "Run `pnpm run seed` before `pnpm test`". Claude used pnpm from the start in it, so it did not go through the npm-to-pnpm switch. I replayed the commands of the earlier failed run through the hook: no lesson asked with the old code, asked with the new.
- I updated the test count in README.md and STATUS.md, and added to the README that `package.json` script names are read and how this fix was checked. `./check`: no FAIL.
- I committed and pushed to main (4628faa) with the three earlier log entries, without `demo-script.md`. This entry goes in a second, log-only commit.

**Files changed:** `solution/lib/lessons.js`, `solution/test/lessons.test.js`, `README.md`, `STATUS.md`, this entry.

**Where it stands:** done. Left for them: a run of the demo script and the video, then submitting.
