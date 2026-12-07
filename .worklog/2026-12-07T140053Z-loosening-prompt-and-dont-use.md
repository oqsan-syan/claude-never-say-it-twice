**Their words:**

> yes, go ahead with fix 2, one commit
> yes go ahead with fix 2, changing those 3 checks is fine. but keep who and why in the prompt, short, e.g. (Ana, 2026-12-07; why: npm rewrites the lockfile)
> also fix 1 still refuses "we dont use yarn" (no apostrophe), "don’t" with a curly one, and "never run yarn". add those, with tests
> then push everything. nothing else

**What I did:**

- Fix 2: the permission prompt for ending or loosening a rule now reads, for example: `never-say-it-twice: This would end or change rule r6, "Use pnpm, not npm." (Ana, 2026-12-07; why: npm rewrites the lockfile). Forbidden: … This rule blocks nothing else. Approve only if you want that.` The shell-filled case starts "This nsit command gets its values from the shell, so it may end or change rule …". The lines meant for Claude are gone from these two prompts; other prompts are unchanged. I changed the three test checks they approved (`block.test.js` "Only the person can approve", `clean.test.js` the same and "rewords") and added a test for the exact prompt with who, when and why. One commit.
- Fix 1, more: "we dont use yarn", "we don’t use yarn" (curly apostrophe) and "never run yarn" (also "do not run") now count as against the tool. Tests added; they fail without the change. Own commit.
- Full suite 175/175, `./check` all PASS. Then I pushed everything, this entry included.

**Files changed:** `solution/lib/decide.js`, `solution/lib/checks.js`, `solution/test/block.test.js`, `solution/test/clean.test.js`, this entry.

**Where it stands:** done and pushed. All four fixes from the last round are in.
