## Their words

> OK, build step 2 including that change.
> When done, tell me in plain words what you found and give me the exact commands for my check, then commit with .worklog/ and push. Don't start step 3.

## What I did

I built step 2. A web-fetch helper agent read the current Claude Code hooks docs for me and reported the documented field names and PreToolUse answers; I wrote all the code and ran all the tests.

I filled in plugin.json and added hooks.json, a development probe that does nothing unless NSIT_PROBE_DIR is set, a PreToolUse hook that auto-allows only one plain nsit command, a placeholder bin/nsit that prints its arguments, and tests for the command check. node --test passed 3 of 3 and claude plugin validate passed (with directory-listing warnings).

I ran headless Haiku sessions through try-plugin on copies of the test project in my scratchpad. They showed the real hook field names; that a bare nsit command is refused without the auto-allow and runs with it; that chained and substituted commands did not run (Claude Code flagged those itself too); that a hook deny blocks Bash and Write; and that hook text reaches Claude with the tool result. I wrote the findings and the approved auto-allow change into DESIGN.md, and added a step 11 note to remove the probe.

I did not run an interactive session; that check is theirs. ./check still has one FAIL (README).

## Files changed

- solution/.claude-plugin/plugin.json
- solution/package.json, solution/hooks/, solution/lib/, solution/bin/, solution/test/ (new)
- DESIGN.md
- .worklog/ (this entry; the previous one is committed with it)

## Where it stands

Step 2 is built. Their interactive check of the permission prompt is still open. This entry is written before the commit so it goes into it; if the commit or push fails I'll say so in the reply. Step 3 is not started, as they asked.
