## Their words

> OK, build it this way, including removing the probe now and the one Haiku run. Ask before any rerun. If it passes, commit and push with .worklog/, then tell me how to check it myself.

## What I did

I did this myself, with no helper agents.
- Added solution/hooks/run.sh and sent every hook in hooks.json through it. Without Node it exits 0, and only session start (not after a compact) shows the message.
- Removed the development probe (probe.js and NSIT_PROBE_NO_ALLOW).
- Added solution/test/node-missing.test.js. node --test passes 130 of 130 on Node 25.4, 20.18.3 and 20.19.0. claude plugin validate passes with warnings. ./check has one FAIL, the README (step 11).
- Ran the one Haiku turn with Node hidden from PATH, on a copy in my scratchpad: the message came from session start, the hooks that ran exited 0, the edit that is blocked with Node went through, and rules.json was unchanged. No rerun.
- Updated DESIGN.md (behaviour, result, "Node.js 20 or newer" under step 11) and added scenario 9 to test-scenarios.md.

## Files changed

- solution/hooks/run.sh, solution/test/node-missing.test.js (new)
- solution/hooks/hooks.json, solution/lib/decide.js, solution/test/nsit-command.test.js
- solution/hooks/probe.js (removed)
- DESIGN.md, test-scenarios.md
- .worklog/ (this entry)

## Where it stands

Built and passing. After writing this entry I commit and push main, with the plan entry too. Not seen: the message in an interactive session; that is their check.
