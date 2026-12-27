# PackageForge

Ubuntu package helper by A.R.J. A native Linux desktop application
(AppImage and .deb) for inspecting installed packages, updates, sizes,
orphaned automatic packages, residual configuration, and the downloaded
package cache, with preview-first confirmed changes.

Official GitHub: https://github.com/ARJ-CODEX/packageforge

## Highlights

- **Overview** — installed, manual, automatic, and held counts; total
  installed size; upgradable count; cache size; package-list freshness;
  reboot-pending state; older kernels; largest packages.
- **Installed** — filter, search, and sort thousands of packages by size,
  name, or section; detail view with candidate version, dependencies, and
  installed reverse dependencies.
- **Search** — find available packages in the local lists and preview an
  installation with every dependency it would add.
- **Updates** — upgradable packages with installed and candidate versions,
  upgrade simulation, list refresh, upgrade all or one.
- **Cleanup** — orphaned automatic packages found by simulation, residual
  configuration, downloaded cache analysis, older kernels.
- **History** — recent package transactions without command lines.
- **Export** — a local JSON report of installed packages.

## Safety model

Reading never changes the system and never needs a password. Every change
is a plan first: exact command preview, simulation where the system tools
support it, warnings, and an explicit confirmation checkbox. Confirmed
changes run only through the system administrator prompt (pkexec);
PackageForge never sees your password and never runs a silent privileged
command. If pkexec is unavailable, the plan fails closed and the exact
terminal command is shown instead. Plans expire after five minutes, can
be used once, and are re-simulated immediately before running; a changed
system state refuses the plan instead of executing an unseen change set.
Essential and protected packages cannot be removed or
purged, and a plan is refused if its simulation would remove one.

The renderer is sandboxed with context isolation and no Node integration.
It can request named actions with validated package names only; it can
never supply a command, a path, or shell text.

## Install

Download the AppImage or .deb from the release assets, verify
`SHA256SUMS`, then run the AppImage or install the .deb with your package
manager. Builds are unsigned; no trusted Linux signing identity is
claimed.

## Build from source

Requires Node.js, npm, and a Rust toolchain (for the small read-only
scanner; the app itself falls back to a Node implementation if the scanner
binary is absent, but packaging includes it).

```sh
npm ci
npm run build:scanner
npm test
npm run dist:linux
```

`npm run build:scanner` compiles `rust/` and places the binary at
`bin/packageforge-scan`, which the Linux packaging step bundles as an
extra resource. Skipping it makes the packaging step fail on a fresh
checkout, because `bin/` is not committed.

## Guide

See [GUIDE.md](GUIDE.md). The same guide is available inside the app.

## Pro and sponsor

A Pro path is reserved in the architecture (entitlements and license-key
activation). No Pro checkout or license activation is active in this
release, and the free application is not blocked. You can support A.R.J
voluntarily through the coffee icon in the app, which opens the official
donate page: https://arj-donate.pages.dev. No feature is locked behind a
donation.

## License

Proprietary A.R.J License. See [LICENSE](LICENSE).

## Contributor credit

A verified bug reporter may opt in to be credited by chosen display name
and GitHub profile as a development contributor. A.R.J remains the owner.
See [CONTRIBUTING.md](CONTRIBUTING.md) and [CONTRIBUTORS.md](CONTRIBUTORS.md).

## Version 1.0.4 — interface label cleanup

The redundant author label has been removed from the interface. The three
circular A.R.J link icons (GitHub, A.R.J apps home, and the coffee donate
icon) remain in the menu footer above © A.R.J. Existing settings and user
data are preserved.

Download PackageForge 1.0.4 (AppImage or .deb, Linux x86_64, unsigned) from the official releases page:
https://github.com/ARJ-CODEX/packageforge/releases — verify your download against the published `SHA256SUMS` before installing.

## Version 1.0.3 — A.R.J links update

Three circular A.R.J link icons (GitHub, A.R.J apps home, and the coffee
donate icon) now sit in the menu footer above © A.R.J, with no bottom
footer bar. You can support A.R.J voluntarily through the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. No feature is locked behind a donation.

## Version 1.0.2 — hardening update

Version 1.0.2 hardens the package-plan engine and large-table rendering:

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

Closing the PackageForge window still asks **Stay** or **Exit** first,
with stronger wording when unsaved changes or a running operation would
be lost, and a confirmed exit stops helper processes so no zombie or
orphaned processes remain. Saved data and settings are preserved.

Download PackageForge 1.0.3 (AppImage or .deb, Linux x86_64, unsigned) from
the official releases page:
https://github.com/ARJ-CODEX/packageforge/releases — verify your download
against the published `SHA256SUMS` before installing.
