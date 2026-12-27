# PackageForge 1.0.4

Interface label cleanup update (2026-12-27). Native Linux desktop application: AppImage and .deb (x64), unsigned; verify downloads against SHA256SUMS.

- The redundant author label has been removed from the interface. The three circular A.R.J link icons (GitHub, the A.R.J apps home, and the coffee donate icon) remain in the menu footer above © A.R.J.
- Existing settings and user data are preserved.
- You can support A.R.J voluntarily through the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. No feature is locked behind a donation.

## Downloads

- `PackageForge-1.0.4-linux-x86_64.AppImage` — portable AppImage (x86_64)
- `PackageForge-1.0.4-linux-amd64.deb` — Debian/Ubuntu package (amd64)
- `RELEASE_NOTES.md`
- `SHA256SUMS` — verify downloads with `sha256sum -c SHA256SUMS`

## License

Proprietary A.R.J License.

---

# PackageForge 1.0.3

A.R.J links update by A.R.J. Native Linux desktop application: AppImage and
.deb (x64), unsigned; verify downloads against SHA256SUMS.

- Three circular A.R.J link icons (GitHub, A.R.J apps home, and the
  coffee donate icon) now sit in the menu footer above © A.R.J,
  with no bottom footer bar. Existing settings and user data are
  preserved.
- You can support A.R.J voluntarily through the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. No feature is locked behind a donation.

## Assets

- `PackageForge-1.0.3-linux-x86_64.AppImage`
- `PackageForge-1.0.3-linux-amd64.deb`
- `RELEASE_NOTES.md`
- `SHA256SUMS` — verify downloads against these checksums.

---

# PackageForge 1.0.2

Hardening release by A.R.J. Native Linux desktop application: AppImage and
.deb (x64), unsigned; verify downloads against SHA256SUMS.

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

## Assets

- `PackageForge-1.0.2-linux-x86_64.AppImage`
- `PackageForge-1.0.2-linux-amd64.deb`
- `SHA256SUMS` — verify downloads against these checksums.

---

# PackageForge 1.0.1

Back-law release by A.R.J. Native Linux desktop application: AppImage and
.deb (x64), unsigned; verify downloads against SHA256SUMS.

- Closing the window now asks Stay / Exit first, with stronger wording when
  unsaved changes or a running operation would be lost.
- Internal Back/navigation is immediate unless unsaved data or a running
  operation is at stake, then it asks with clear Keep/Discard options.
- A confirmed exit runs cleanup and waits for helper processes to end, so
  no zombie or orphaned processes remain. Saved data and settings are
  preserved.

- Similar-bugs audit fixes: apt/pkexec helper processes are killed as a whole process group so no grandchild can hang a plan or outlive the app, and after a change runs, PackageForge re-reads the package state and verifies every planned package before reporting success.

- Permanent-test audit: package actions now take a synchronous main-process claim, so two plans can no longer run apt/pkexec concurrently.

---

# PackageForge 1.0.0

Ubuntu package helper by A.R.J. Native Linux desktop application:
AppImage and .deb for x86_64. No web or PWA release.

## What is included

- Overview: installed/manual/automatic/held counts, total installed size,
  upgradable count, downloaded cache size, package-list freshness,
  reboot-pending state, older kernels, largest packages.
- Installed packages: filter, search, sort, sizes, marks, holds, detail
  view with candidate version, dependencies, and reverse dependencies.
- Search available packages in local lists, with install preview.
- Updates information with background upgrade simulation, list refresh,
  upgrade all, and upgrade one.
- Cleanup analysis: orphaned automatic packages from simulation, residual
  configuration, downloaded cache, older kernels.
- Package history without command lines, and a local JSON export.
- Complete guide inside the app and as GUIDE.md.
- Hamburger menu, Back navigation, reduced-motion and large-text options.
- Bundled Rust scanner for status summary and cache scan, with Node
  fallback (measurements in docs/RUST_ASSESSMENT.md).

## Safety

Every change is previewed with its exact command and a simulation where
supported, needs an explicit confirmation checkbox, expires in five
minutes, can be used once, and runs only through the system administrator
prompt. Without that prompt, PackageForge fails closed and shows the exact
terminal command. Essential and protected packages cannot be removed or
purged. PackageForge never sees your password and never runs a silent
privileged command.

## Pro and sponsor

Architecture placeholder only. No payment, checkout, wallet, or license
activation is active, and no feature is blocked.

## Verification

- 21 automated unit/hostile-input/stress/security/accessibility tests.
- Icon framing tests: transparent outside the frame, no white, safe-zone
  containment, circle/squircle/rounded masks, 96/64/48/32 px.
- Real-data simulation and in-app journeys at desktop and small window
  sizes, including the confirmation flow up to Cancel; no change was
  executed during testing. See docs/LESSONS.md.
- Verify downloads against `SHA256SUMS` in the release assets.

## Signing status

Builds are unsigned. No trusted Linux signing identity is claimed.

## License

Proprietary A.R.J License. See LICENSE.
