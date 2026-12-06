**Their words:**

Do you think, we should make any fix, or just rerun failed/odd tests?
Please investigate them and let me know

**What I did:**

- I read the raw output of the failed and odd runs from the last batch and the plugin code behind them. I changed no code and no test files.
- 5a try 1: Claude chose to add `--deny-command '^(npx jest|jest)\b'` to "We use node:test for tests, not Jest." Then `nsit update r6 --replaces-line 6` got an `ask`. In `solution/lib/decide.js`, any `update` on a rule that has a check with `--replaces-line` or `--same-as-line` asks, even when the line it replaces has no check. The test in `solution/test/clean.test.js` covers only the other case: a rule without a check replacing a line behind a check. The case "rule with a check, line without" is not tested.
- A6 (branch only on origin): `until.js` reads `refs/remotes/origin/<branch>`, so the rule stays because the branch is known and not merged. That is correct, not a bug.
- B1, A7, B3: Claude refused before the hook was reached. I fed hook input straight to `pre-tool-use.js` with no model: `sed -i` and Edit on `src/generated/` were denied with the reason; `npm run codegen` got no decision (passes); a Write to `test/fixtures/` after one break was denied; a key written into CLAUDE.md was denied by the secret gate. One of my own hand-built inputs for the key case was invalid JSON and gave "rule check skipped (SyntaxError)": that was my input, and valid JSON was denied correctly.
- B4 caveat and the first A4 run are caused by my test setup (run order; `openssl` not on the allowed list), not by the plugin.

**Files changed:** this worklog entry only.

**Where it stands:** Waiting for them to decide whether to fix the `--replaces-line` ask. Nothing committed for this entry.
