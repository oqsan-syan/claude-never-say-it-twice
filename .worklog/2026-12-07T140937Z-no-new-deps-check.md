**Their words:**

> [screenshot: a Claude Code session on their morgan copy; "lena says no new deps, too many people install this" saved as a reminder only, and Claude saying nsit rejected its block pattern as too broad]
> tried my own words on morgan: "lena says no new deps, too many people install this". saved fine, but the block was refused: "it would also block pnpm add dayjs". that's exactly what the rule forbids. claude's pattern was:
> ^(npm (i|install|add)|pnpm (i|install|add)|yarn add|bun (i|install|add))( +(-[DEOPS]|--dev|--exact|--save(-dev|-exact|-optional|-peer|-prod)?))* +[^- ]
> when the rule is clearly about not adding dependencies/packages/deps/libraries, allow blocking the add-a-package commands. plain npm install / pnpm install must still never be blocked by it. add tests, don't change existing ones, commit, push. nothing else

**What I did:**

- In `commandProblem`, an everyday command that adds a named package (`pnpm add dayjs`, `yarn add dayjs`) is now excused when the rule clearly says no new dependencies, deps, packages or libraries ("no new deps", "don't add packages", "never add a library", "no runtime dependencies", "avoid adding deps"; curly apostrophes count). `package.json` and a `packages/` folder don't count as dependencies.
- A plain `pnpm install` is never excused, so any check that would also block it (`^pnpm\b`, `^(pnpm|yarn) (add|install)\b`) is still refused. `npm test` stays protected too.
- New test with Claude's exact pattern: saved; `pnpm add dayjs` counted once, then `npm install --save-dev left-pad` and `yarn add lodash` blocked; `npm install`, `pnpm install`, `npm i`, `npm ci`, `npm test`, `pnpm install --frozen-lockfile` never blocked. It fails without the change. No existing test changed.
- Full suite 176/176, `./check` all PASS. One commit for the fix, one for this entry, then I pushed.

**Files changed:** `solution/lib/checks.js`, `solution/test/block.test.js`, this entry.

**Where it stands:** done and pushed.
