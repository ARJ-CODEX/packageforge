# PackageForge research notes

Owner: A.R.J. FORGE brand. Written before implementation; no external text
or code was copied, and no competing product is named in the application.

## What a package helper must get right

- The system has three layers: the low-level package database tool tracks
  installed packages and files; the high-level resolver reads repository
  lists, resolves dependencies, downloads archives, and drives the
  low-level tool; the mark tool records whether each package was requested
  manually or pulled in automatically. A helper must read from the right
  layer and never reimplement dependency resolution.
- Manual versus automatic marks decide orphan cleanup: automatic packages
  that nothing depends on are proposed for removal. A directly used tool
  that was never requested by name can be proposed, so the user must be
  able to mark it manual from the same screen.
- Simulation (`--simulate`) is the safe preview primitive: it prints the
  exact install/remove plan without changing anything and without
  privileges. Every destructive or installing action should be simulated
  first and refused if simulation fails.
- Removal keeps system configuration; purge deletes it. The difference
  must be explicit in labels and warnings. Neither touches home-folder
  user data.
- Held packages are skipped by upgrades and can silently block them; held
  state must be visible wherever versions are shown.
- Residual configuration (removed package, config remains) is a distinct
  state worth its own cleanup path.
- The downloaded archive cache is safe to clear and often large; clearing
  only obsolete archives is the gentler option.
- Package lists go stale. Search and update information must carry a
  freshness signal, and an empty list must be reported as empty, not as
  "no updates".
- Old kernels accumulate; listing them is useful, auto-removing them is
  dangerous. Keep the running kernel plus a fallback.
- A standard upgrade does not remove packages; held-back packages must be
  reported, not hidden.

## Desktop application standards applied

- Sandboxed renderer, context isolation, no Node integration, narrow
  named IPC operations, sender and payload validation in the main process,
  content security policy, navigation and window-open denial, permission
  denial, single instance.
- No shell anywhere: commands are argv arrays built from an allowlist of
  named actions and validated package names.
- Privilege only through the system administrator prompt, after an
  explicit confirmation showing the exact command. No silent privileged
  execution and no password handling in the application.
- Plans expire and are single-use, so a preview cannot run against a
  changed system state.
- Child processes are tracked, timed out, output-capped, and killed on
  quit; no orphaned workers remain.
- Reduced-motion support (system preference and in-app toggle), keyboard
  focus visibility, large-text option, text wrapping instead of overflow,
  horizontal table scrolling on narrow windows.
- Unsigned Linux builds are stated honestly with published checksums.

## Differentiating choices

- Fail-closed protected-package policy that goes beyond the system tools:
  essential/required/core packages cannot be removed, and a plan whose
  simulation would remove one as a side effect is refused.
- Confirmation requires reviewing the exact command plus a checkbox; the
  terminal equivalent is always visible, and is the only path when the
  administrator prompt is unavailable.
- History without command lines, so unrelated local detail in recorded
  commands is never displayed.
- Distinct FORGE identity: glossy black dominant, gold, red accent
  (exact percentages unconfirmed), package-cube icon with a seal.
