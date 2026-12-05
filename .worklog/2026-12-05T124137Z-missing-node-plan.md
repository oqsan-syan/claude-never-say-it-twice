## Their words

> Read @DESIGN.md , @test-scenarios.md  and the last entries in .worklog/. The organisers advise that hooks check Node.js is there and fail gracefully: if Node is missing, nothing is blocked and I see one clear message saying never-say-it-twice needs Node.js. Add Node to the README requirements listed for step 11. Explain your plan in plain words, including how you test it without removing Node from my machine, and wait for my OK before building.

## What I did

I did this myself, with no helper agents.
- Read the files and looked at the hooks. Checked that a PATH of /usr/bin:/bin on this machine has no node.
- Added Node.js to the README requirements under step 11 in DESIGN.md.
- Explained the plan for the missing-Node check and how to test it. I built nothing else and ran no model sessions.

## Files changed

- DESIGN.md
- .worklog/ (this entry)

## Where it stands

Waiting for their OK before building. Not committed.
