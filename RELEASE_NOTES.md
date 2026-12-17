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
