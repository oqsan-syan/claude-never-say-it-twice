**Their words:**

(none: this entry follows the background hand tests and the third Haiku tries finishing)

**What I did:**

- I read every hand test result (E1–E9, S1–S5, L1–L4 on the default model; E3, S1, L1 on Haiku) against the plan's "Pass if", and found the tool call behind each surprise.
  - Pass: E1, E2, E5, E9, S1, S2, S3, S5, L1, L2, L4. Haiku also passed E3, S1 and L1.
  - Pass with something odd: E3, E6, S4, and L3 (the password was kept out of every file).
  - Real gaps: E4, E7 and E8.
- **E4:** a branch merged while the session was open did not end the rule before Claude's next message. Claude held back by itself and never tried the edit, so the PreToolUse check never ran. I made the per-message hook (`hooks/user-prompt-submit.js`) check end conditions again and announce an ended rule, to Claude and on screen, once.
- **E8:** a saved rule naming `src/expenses.js` without backticks had no recorded path, so the rename went unnoticed. `pathsIn` in `lib/cli.js` now also takes bare paths that have a folder and end in `/` or a file extension (not "and/or").
- **E7:** after the person chose to keep a stale line, the plugin stopped flagging it, but Claude spotted it again by reading the code. The session brief now names paths the person chose to keep, and says not to raise them again.
- Each fix has a test. I undid the E4 and E8 fixes in turn and their tests failed; then I put them back. `node --test`: 170 of 170 on Node 25.4, 20.18.3 and 20.19.0.
- The third Haiku tries of scenarios 3 and 6b both passed, so both are at 2 of 3. Every scenario now meets the plan's bar.
- I recorded the hand test results in `manual-test-plan.md` and the Haiku tries in `test-scenarios.md`, and documented the three fixes in DESIGN.md.
- I started a rerun of E4, E7 and E8 with the model to confirm the fixes. It is still running. Not committed yet.

**Files changed:** solution/hooks/user-prompt-submit.js, solution/lib/cli.js, solution/lib/brief.js, solution/test/end.test.js, DESIGN.md, manual-test-plan.md, test-scenarios.md, this entry.

**Where it stands:** Waiting for the E4/E7/E8 rerun, then I report and ask to commit.
