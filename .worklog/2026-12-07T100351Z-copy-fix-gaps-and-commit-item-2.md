**Their words:**

don't commit yet. the copy fix lets some writes into a blocked folder through:
- rsync -t a.js src/generated/  (-t on rsync is not a target folder)
- cp -rt src/generated a.js b.js
- also rsync --remove-source-files deletes the source, so it should count like mv
fix those, add tests, then commit and push item 2

**What I did:**

- They were right: my copy fix read `-t` as a target folder for every copy tool, missed `-t` inside a cluster, and let `rsync --remove-source-files` through.
- I rewrote how a copy's destination is found, in `solution/lib/checks.js`. The destination is the last file named, and only when that is sure. In these cases every path the command names counts as written, as before the fix:
  - `-t` or `--target-directory` on `cp` or `ln`, also inside a cluster such as `-rt`;
  - `--remove-source-files` on `rsync`;
  - any option after the first file name, which may take a value;
  - fewer than two file names.
- On `rsync` and `scp`, `-t` is no longer read as a target. I also dropped `install` from the copy tools, because `install -d` creates every folder it names.
- I added 11 blocked cases to the copy test, their three and others like them (`cp -t … -r`, `--target-directory=`, `ln -st`, an option after the file names, one file name, `install -d`). I added 2 cases that must not be blocked: `rsync -t` and `scp` copying out of the folder.
- I checked that the tests catch the gaps: I removed each of the three new guards in turn, and each time a test failed. Then I put the file back.
- `node --test`: 165 of 165 on Node 25.4, 20.18.3 and 20.19.0. I updated the copy paragraph in DESIGN.md. `./check`: no FAIL; one WARN for the uncommitted entries, which this commit fixes.
- I committed item 2 with these fixes and the work log entries, and pushed main the normal way.

**Files changed:** solution/lib/checks.js, solution/test/block.test.js, DESIGN.md, this entry (plus the item 2 files from the entry before, in the same commit).

**Where it stands:** Item 2 committed and pushed. Next: item 3, the secrets runs, headless.
