**Their words:**

> I want you to go over the full file and make sure we have strong demo, covering the main cases
> We already have a @demo-script.md , but let's go over again, and make it better , make sure we show all the main cases, but meanwhile we keep it short and dedicated.
>
> this is the starter kit Readme
> ```
> [pasted: the hackathon starter kit README (the spec, six jobs, submission checklist, rules), about 100 lines]
> ```

**What I did:**

- I read STATUS.md, README.md, the old `demo-script.md`, a second script outside the repo (`../demo-recording.md`), and the plugin's messages and checks.
- I rewrote `demo-script.md`: 13 short scenes ending at 2:55, with a table mapping the six jobs (numbered as in the spec) and the extras to scenes. It now shows the out-of-date CLAUDE.md line being caught (the old script fixed it before recording), a test-only rule applied in a new session, the seed lesson used in a new session, warn then block on `src/generated/`, and a setup that keeps the home folder off screen.
- I dry-ran the prompts with a real model (default, Sonnet 5.5, headless, scratch copies) using the existing test harness. In the first order the failure lesson was not saved: after the pnpm rule Claude retried with `pnpm test`, which the plugin does not match to the failed `npm test`. With the test run moved first it was saved. On the second `src/generated/` request Claude refused without trying; a reworded prompt got the edit blocked in 2 of 2 tries.
- I ran the script's setup commands in zsh on a throwaway copy, and `./check`: no FAIL, one WARN (an uncommitted log entry).
- I did not change the plugin, `../demo` or `../demo-recording.md`, and did not commit.

**Files changed:** `demo-script.md`, this entry.

**Where it stands:** done, waiting for them to do one interactive dry run before recording, and to say whether to add the lesson limitation to the README.
