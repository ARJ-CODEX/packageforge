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
terminal command is shown instead. Plans expire after five minutes and can
be used once. Essential and protected packages cannot be removed or
purged, and a plan is refused if its simulation would remove one.

The renderer is sandboxed with context isolation and no Node integration.
It can request named actions with validated package names only; it can
never supply a command, a path, or shell text.

## Install

Download the AppImage or .deb from the release assets, verify
`SHA256SUMS`, then run the AppImage or install the .deb with your package
manager. Builds are unsigned; no trusted Linux signing identity is
claimed.

## Guide

See [GUIDE.md](GUIDE.md). The same guide is available inside the app.

## Pro and sponsor

A Pro and sponsor path is reserved in the architecture (entitlements and
license-key activation). No payment, checkout, wallet, or activation is
active in this release, and the free application is not blocked.

## License

Proprietary A.R.J License. See [LICENSE](LICENSE).

## Contributor credit

A verified bug reporter may opt in to be credited by chosen display name
and GitHub profile as a development contributor. A.R.J remains the owner.
See [CONTRIBUTING.md](CONTRIBUTING.md) and [CONTRIBUTORS.md](CONTRIBUTORS.md).

## Version 1.0.1 — closing and unsaved changes

Closing the PackageForge window always asks **Stay** or **Exit** first, so the
app never closes by accident from its main screen. The question is
stronger when there are unsaved changes or work is running, and choosing
Stay leaves everything untouched. Internal Back/navigation is immediate
unless unsaved data or a running operation would be lost. If a package operation (apt/pkexec) is running, the exit question warns that stopping it mid-transaction can leave packages needing repair.
After you confirm Exit, PackageForge stops its own helper processes and waits
for cleanup, so no zombie or orphaned processes are left behind. Saved
data and settings are preserved.

Download PackageForge 1.0.1 (AppImage or .deb, Linux x86_64, unsigned) from
the official releases page:
https://github.com/ARJ-CODEX/packageforge/releases — verify your download
against the published `SHA256SUMS` before installing.
