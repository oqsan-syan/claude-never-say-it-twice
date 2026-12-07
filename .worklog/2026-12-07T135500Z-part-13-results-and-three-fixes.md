**Their words:**

> I did all 8 steps of part 13 by hand, all passed. please put that in the results table. then fix these, carefully, I don't want to break what works:
> - "use npm, not pnpm" can't be enforced, nsit says it's "too broad" because of pnpm add dayjs in EVERYDAY. same for yarn. allow it only when the rule is clearly against that tool
> - the permission prompt when loosening a rule is too long and talks to Claude. make it short and plain, wording only
> - "r6 has ended" should say which rule
> - these secrets are still saved in full (fake values): "Our API key (staging): <32 hex>", curl -u admin:<pass>, mysql --password <pass> and -p<pass>, "password <word>" without "is". keep commit hashes, mkdir -p, ssh -p 2222, PORT=3000 as they are
> one commit per fix, so I can undo any one of them. add tests. if you have to change an existing test to make it pass, stop and ask me first. nothing else

> can you continue?

**What I did:**

- I filled the "Part 13, steps 1 to 8" row in `manual-test-plan.md`: pass, by hand, all 8 steps passed (as they told me). Own commit.
- Fix 1 (pnpm/yarn too broad): in `commandProblem`, an everyday install command (`pnpm add dayjs`, `pnpm install`, `yarn add dayjs`) is now excused when the rule clearly speaks against that tool ("not pnpm", "no yarn", "instead of yarn", "don't use pnpm", ...). `npm test` and other non-install commands stay protected, so `^npm` for "Use pnpm, not npm." is still refused as the existing tests require. Checks spotted in CLAUDE.md lines use a strict mode and are unchanged. New test; I checked it fails without the fix. Own commit.
- Fix 2 (loosening prompt wording): not done. Any short, plain wording breaks three existing test checks (`block.test.js:358` and `clean.test.js:259` look for "Only the person can approve", `clean.test.js:284` for "rewords"). As they asked, I stopped there and am asking them before changing those tests.
- Fix 3 ("r6 has ended"): the on-screen message now reads `r6 has ended: "<the rule's words>" (<reason>)`, cut at 120 characters. The existing "r1 has ended" checks still pass. New test; fails without the fix. Own commit.
- Fix 4 (secrets): the gate now hides a value after a bracketed note ("API key (staging): X"), the password in `curl -u user:X` / `--user`, `--password X` on any command, `-pX` on mysql/mysqldump/mariadb and the like, and "password X" with no "is" (a value with a digit or symbol, or a plain word ending the clause, unless it's a word that often follows "password"). Commit hashes, `mkdir -p`, `ssh -p 2222`, `PORT=3000`, `mysql -p` alone, `docker run -u 1000:1000` and ordinary talk about passwords stay unchanged. Two new tests; the hiding one fails without the fix. I found that "Password: see the wiki." already hides "see" before my change; I left it. Own commit.
- After each fix the full suite passed (174/174 at the end, Node 25). `./check`: all PASS. No existing test was changed. Nothing pushed: they asked for commits only.

**Files changed:** `manual-test-plan.md`, `solution/lib/checks.js`, `solution/lib/claude-md.js`, `solution/test/block.test.js`, `solution/lib/notices.js`, `solution/test/end.test.js`, `solution/lib/secrets.js`, `solution/test/secrets.test.js`, this entry.

**Where it stands:** results row and fixes 1, 3 and 4 are done and committed (not pushed). Fix 2 is waiting for them: it needs three existing test checks changed, and I asked first.
