# Changelog

## 1.0.4 — 2026-12-27

- Removed the redundant author label from the interface; the A.R.J link
  icons and © A.R.J remain in the menu footer.
- Existing settings and user data are preserved.

## 1.0.3

- A.R.J links update: three circular icons (GitHub, A.R.J apps home,
  and the coffee donate icon) now sit in the menu footer above
  © A.R.J, with no bottom footer bar. You can support A.R.J voluntarily through the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. No feature is locked behind a donation.
- Unsigned Linux x86_64 AppImage and .deb; verify the SHA-256 checksums.

## 1.0.2

- Hardening update from a full self-audit of the package-plan engine.
- Package plans are stricter: install simulations that would remove a
  protected package are blocked (including architecture-qualified names),
  unknown or prototype-chain action names fail closed, and state checks
  run before the administrator prompt instead of after it.
- Helper processes are bounded and honest: output caps flag truncation
  exactly, timeouts send SIGTERM before SIGKILL to the whole process
  group, and a grandchild holding an output pipe can no longer hang a
  plan or outlive the app.
- After a change runs, PackageForge re-reads the package state and
  verifies every planned package before reporting success; reported
  verification failures are capped so a large failure cannot flood the
  interface.
- Large package tables render in time-budgeted chunks with fixed layout,
  so thousands of rows stay smooth without overflowing their frames;
  focus and scroll position survive re-renders.
- Export writes are atomic and success is reported only after the write
  completes; cancelling or failing an export is reported honestly.
- Old-kernel detection matches the running kernel release exactly, and
  the residual-configuration purge cap covers realistic counts while
  staying bounded.
- Unsigned Linux x86_64 AppImage and .deb; verify the SHA-256 checksums.

## 1.0.1

- Back law: closing the PackageForge window now asks Stay / Exit first, with
  stronger wording when unsaved changes or a running operation would be
  lost. Internal Back/navigation stays immediate unless unsaved data or a
  running operation is at stake, then it asks with clear options.
- Confirmed exit runs cleanup and waits for helper processes to end, so
  no zombie or orphaned processes remain. Saved data/config preserved.
- Unsigned Linux x86_64 AppImage and .deb; verify the SHA-256 checksums.

- Permanent-test audit: package actions now take a synchronous main-process claim, so two plans can no longer run apt/pkexec concurrently.

## 1.0.0

- Initial release by A.R.J.
- Overview: installed/manual/automatic/held counts, total installed size,
  upgradable count, cache size, package-list freshness, reboot-pending
  state, older kernels, largest packages.
- Installed packages: filter, search, sort, sizes, marks, holds, and a
  detail view with candidate version, dependencies, and reverse
  dependencies.
- Search available packages in local lists, with install preview.
- Updates information with upgrade simulation, list refresh, upgrade all,
  and upgrade one.
- Cleanup analysis: orphaned automatic packages (from simulation),
  residual configuration, downloaded cache, older kernels.
- Every change is a previewed plan with exact command, simulation where
  supported, explicit confirmation, five-minute expiry, single use, and
  execution only through the system administrator prompt. Without that
  prompt, PackageForge fails closed and shows the exact terminal command.
- Essential and protected packages cannot be removed or purged.
- Bundled Rust scanner for package-status summary and cache scan, with a
  Node fallback; see docs/RUST_ASSESSMENT.md for measurements.
- Complete in-app guide and GUIDE.md, reduced-motion and large-text
  options, hamburger menu, Back navigation.
- Pro and sponsor architecture placeholder only; no payment is active.
