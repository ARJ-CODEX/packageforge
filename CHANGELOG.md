# Changelog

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
