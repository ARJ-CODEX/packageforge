# PackageForge lessons

Owner: A.R.J. Mistakes found while building and simulating PackageForge,
with solutions, recorded for reuse in later applications.

## Simulation findings (real system data, read-only)

1. **Updates view blocked on simulation (45.7 s).** The first journey
   loaded the upgradable list and the upgrade simulation together; the
   simulation alone takes ~35 s wall time on a throttled CPU (6 s user).
   Solution: return the list first, fetch the simulation separately in the
   background, cache it for 60 seconds, and show a running note. Updates
   view dropped to 3.5 s in the same journey.
2. **Misleading orphan warning.** The autoremove confirmation warned that
   "1 additional package would be removed" — the orphan itself, counted as
   an extra because the plan carries no package names. Solution: for
   orphan cleanup, simulated removals are the plan, not extras. Covered by
   a unit test.
3. **Search truncation was invisible.** A broad search hit the 300-row cap
   with no indication. Solution: parse one extra row to detect truncation
   and label the result count as truncated.
4. **Cleanup analysis repeated the orphan simulation on every visit.**
   Solution: 60-second cache, invalidated after any executed plan, with
   the Refresh button forcing a new analysis.
5. **Empty package lists are a real state.** At first run the lists were
   empty, so search and updates had nothing to report. The application
   states list freshness explicitly instead of implying "no updates".
   Later the lists were populated (177 upgradable) and the same views
   worked unchanged.

## Build mistakes

6. **Rust `endsWith` typo** (JavaScript habit) failed the first compile;
   the compiler suggestion fixed it. Recorded because cross-language
   habits are a recurring source of first-build failures.
7. **Unbuffered Rust stdout** made the 5,000-file cache scan slower than
   Node; per-line `println!` locks each time. Solution: `BufWriter` over
   a locked stdout handle. Measured before/after in
   docs/RUST_ASSESSMENT.md.
8. **`node --test tests/` does not discover tests** on this Node version;
   the directory argument is treated as a test file. Solution: glob
   `tests/*.test.mjs` in the test script.
9. **Icon framing test counted the frame as artwork.** The gold frame line
   and red inner line tripped the safe-zone check. Solution: measure the
   cube/seal colors inside an interior region; the frame is the frame.
10. **Tape seam overhung the cube bottom** in the first icon render
    (rectangular tape over a pointed bottom vertex). Solution: pointed
    tape polygon matching the cube geometry; verified on the contact
    sheet at circle/squircle/rounded masks and 96/64/48/32 px.
11. **Copied contributor file carried another app's repository link**
    (observed in a sibling app). Solution: check every copied template
    link; PackageForge files point to its own repository path.

## Safety decisions worth reusing

- Never fall back from a missing administrator prompt to a silent
  privileged command; fail closed and show the exact terminal command.
- Drop recorded command lines from history views; they can contain
  unrelated local detail.
- Refuse plans whose simulation removes a protected package as a side
  effect, not only plans that name one directly.
- Keep the smoke/journey driver gated behind an environment variable, and
  make it cancel confirmation dialogs instead of confirming, so heavy
  end-to-end simulation never executes a real change.
12. **Debian packaging ran out of space in /tmp.** The fpm step failed with
    ENOSPC because /tmp is a 512 MB tmpfs here. Solution: build with
    `TMPDIR` pointed at a workspace directory. The AppImage had already
    built, which made the failure look format-specific when it was not.

## Back law (2026-12-17)

- **Lesson:** PackageForge closed its window with no Stay/Exit question, so a stray
  close could discard unsaved work or stop a running operation silently, and
  child-process cleanup on quit was fire-and-forget.
- **Fix:** the main process intercepts window `close` (`back-law.js`),
  asks Stay / Exit (stronger wording when the renderer reports unsaved
  changes or running work, or the main process knows work is running), and
  after a confirmed Exit runs cleanup and awaits it (SIGTERM, bounded wait,
  then SIGKILL for survivors) so no zombie/orphaned processes remain.
  Internal Back/navigation is immediate unless unsaved data or a running
  operation would be lost. Smoke/simulation runs bypass the prompt.
- **Reuse:** keep the renderer dirty/running report honest whenever a new
  editor or long operation is added, and cover the guard with
  `tests/back-law.test.mjs`.

## Similar-bugs audit (2026-12-17)

- **Spawn wrappers settled only on `close` and killed only the direct
  child.** apt/pkexec grandchildren inheriting the pipes could hang a
  plan past its timeout and survive quit as orphans. Fix: shared
  `run-child.js` process-group runner with exit-grace settle and group
  kill on timeout/quit, covered by real grandchild-pipe tests.
- **Exit code 0 is not read-back verification.** A plan was reported
  complete without re-checking package state. Fix: after execution,
  re-read installed state and verify every planned package (and every
  simulated removal/install for autoremove/upgrade, and an empty cache
  for cache-clean) via `core.verifyPlanOutcome`; a mismatch is reported
  as failure with the exact packages. Actions whose outcome cannot be
  proven from state (list refresh, autoclean) honestly report
  `verified: null`.
- **CSP check:** no inline style attributes existed; meter widths were
  already set through CSSOM `style.width`, which `style-src 'self'`
  allows. A regression test now keeps it that way.

## Visual overflow audit (2026-12-17)

- **Kernel version strings overflowed bar rows at 800px (2026-12-17 overflow audit).**
  The fixed 104px last column of `.bar-row` clipped long version strings in
  Overview/Cleanup kernel rows (6/75 checks failed). Solution:
  `overflow-wrap:anywhere` on card/bar-row/modal text, `min-width:0` on
  grid/bar-row/kv children, bar-row reflows to two columns under 900px,
  tabular numbers. Regression harness: `tools/ui-overflow.js` +
  `tools/ui-stub-preload.js` (75/75 pass after the fix).

## Permanent-test audit (2026-12-17, group C)

- **No main-process job claim:** plan tokens were single-use, but two
  different plans could execute apt/pkexec concurrently (renderer
  disabling was the only guard). Fix: synchronous main-process claim
  taken before the plan is consumed, so a refused second plan stays
  valid for retry and returns an honest busy error.
