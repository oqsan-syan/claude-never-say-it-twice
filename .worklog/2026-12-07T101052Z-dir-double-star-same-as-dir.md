**Their words:**

one more real gap, older than today: if a rule is saved as src/generated/** (not src/generated/), then rm -rf src/generated and cp a.js src/generated/ are not blocked. treat dir/** the same as dir/, add a test, commit and push. nothing else

**What I did:**

- I found the cause in `matches()` in `solution/lib/paths.js`. `src/generated/**` became the pattern `^src/generated/.*`, which never matches the folder `src/generated` itself. `holds()` only looks at folders above the pattern's base, so it missed the folder too.
- I changed `matches()` to strip a trailing `/**` before matching, so `dir/**` names the folder and everything in it, like `dir/`. Whether the pattern is tied to the project root is worked out before the strip, as in .gitignore. So `generated/**` still means only the top-level `generated`, and `src/generated/**/*.js` is unchanged.
- I added one test in `solution/test/block.test.js`, with a rule saved as `src/generated/**`:
  - blocked: `rm -rf src/generated`, `cp a.js src/generated/`, `cp a.js src/generated`, `mv src/generated /tmp/gen`, `cd src && rm -rf generated`, `rm -rf src`;
  - not blocked: `ls`, a copy out of the folder, `src/generated-old`, `lib/src/generated`;
  - five direct `matches()` checks of the anchoring.
- I put the old line back for a moment: the new test failed. With the fix it passes. `node --test`: 166 of 166 on Node 25.4, 20.18.3 and 20.19.0.
- As asked, nothing else: the README still says 165 unit tests, and DESIGN.md is not updated for this. Both can be done in the README refresh (item 6).
- Committed and pushed main the normal way.

**Files changed:** solution/lib/paths.js, solution/test/block.test.js, this entry.

**Where it stands:** Done and pushed. README test count and DESIGN.md wording left for item 6.
