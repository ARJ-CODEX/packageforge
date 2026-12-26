'use strict';
/* PackageForge 1.0.3 in-app guide, generated from GUIDE.md so the two never drift. */
window.PACKAGEFORGE_GUIDE = [
 {
  "title": "Safety model, in one page",
  "blocks": [
   {
    "list": [
     "Reading package information never changes your system and never needs a password.",
     "Any install, removal, purge, upgrade, cleanup, hold, or mark change is first turned into a plan. The plan shows the exact command, a simulation of what the system tools would do (where simulation is supported), and warnings about extra packages or deleted configuration.",
     "Nothing runs until you tick the confirmation box and press the confirm button. The change then runs through the system administrator prompt (pkexec), which asks for your password in a system dialog. PackageForge never asks for, sees, or stores your password, and never runs a silent privileged command.",
     "If the administrator prompt is not available on your system, PackageForge refuses to run the change itself and shows the exact command you can run in a terminal instead.",
     "Plans expire after five minutes and can be used once. Immediately before a confirmed plan runs, its simulation is checked again; if the system state has changed since the preview, the plan is refused and a new preview is required instead of executing something you never saw.",
     "Essential and protected packages (for example the package tools themselves, the C library, and the init system) cannot be removed or purged from PackageForge, and a plan is refused if its simulation shows a protected package would be removed as a side effect."
    ]
   }
  ]
 },
 {
  "title": "Overview",
  "blocks": [
   {
    "p": "The Overview shows the operating system, kernel, installed package count, manual and automatic counts, held packages, total installed size, residual configuration count, upgradable count from the package lists already on the system, downloaded cache size, package-list freshness, whether a reboot is pending, older installed kernels, and the largest installed packages."
   },
   {
    "p": "Package lists can be old or empty on a fresh system. The upgradable count and search results only reflect the lists already downloaded; use \"Refresh package lists\" in Updates to download current lists. Refreshing lists changes no installed package."
   }
  ]
 },
 {
  "title": "Installed packages",
  "blocks": [
   {
    "p": "Search by name, description, or section. Filter by all, installed, manual, automatic, held, or residual configuration. Sort by name, size, or section. Sizes are the installed size reported by the package database; shared files and filesystem overhead mean real disk use differs slightly."
   },
   {
    "p": "Select a package to see its version, architecture, section, priority, mark, hold state, candidate version, dependencies, installed reverse dependencies, and full description. From the detail view you can plan an upgrade, removal, purge, hold or release, or mark change. Protected packages show why removal is refused."
   },
   {
    "p": "Manual packages are ones you (or the installer) asked for directly. Automatic packages were pulled in as dependencies. Marking a package manual protects it from orphan cleanup; marking it automatic allows a later orphan cleanup to remove it if nothing depends on it."
   }
  ]
 },
 {
  "title": "Search available packages",
  "blocks": [
   {
    "p": "Type at least two characters and press Search. Results come from the package lists already on the system, so refresh the lists first if results look empty or old. Open a result to see its description and candidate version, then plan an installation. The installation preview lists every dependency that would be installed with it."
   }
  ]
 },
 {
  "title": "Updates",
  "blocks": [
   {
    "p": "Updates lists packages with a newer candidate version in the local lists, with the installed and candidate versions, plus a simulation summary of a full upgrade. You can refresh the package lists, upgrade everything, or upgrade one package. A standard upgrade never removes packages to satisfy dependencies; if some packages are held back, the simulation summary says how many were not upgraded."
   }
  ]
 },
 {
  "title": "Cleanup analysis",
  "blocks": [
   {
    "p": "Cleanup is analysis first, action second:"
   },
   {
    "list": [
     "Orphaned automatic packages are found by simulating the system orphan cleanup, so the list is exactly what the system tools propose. Review it: a tool you use directly but never installed by name can be marked automatic and appear here. Mark such a package manual instead of removing it.",
     "Residual configuration belongs to packages already removed; purging it deletes their remaining system configuration files only.",
     "The downloaded package cache holds .deb files kept after installation. Clearing it frees space and does not affect installed packages, but a later reinstall needs a new download. Clearing only obsolete files keeps current versions cached.",
     "Older kernels are listed for information. PackageForge never plans kernel removal on its own; keep at least the running kernel and one fallback."
    ]
   },
   {
    "p": "Each cleanup action shows its exact command and, where supported, a simulation before you confirm."
   }
  ]
 },
 {
  "title": "History",
  "blocks": [
   {
    "p": "History shows recent package transactions recorded by the system: dates and installed, upgraded, removed, or purged packages. Command lines are not shown."
   }
  ]
 },
 {
  "title": "Export",
  "blocks": [
   {
    "p": "\"Export report\" on the Overview saves a JSON report of installed packages (name, version, architecture, size, status, mark, hold) to a file you choose. The report stays on your computer; PackageForge sends nothing over the network by itself. Network use happens only inside the system package tools when you confirm a list refresh, install, or upgrade."
   }
  ]
 },
 {
  "title": "Pro and sponsor",
  "blocks": [
   {
    "p": "The free application is complete for package inspection and safe, preview-first changes. A Pro path is planned in the architecture (feature entitlements and license-key activation), but no Pro checkout or license activation is active in this release, and no feature is blocked waiting for it. You can support A.R.J voluntarily through the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. No feature is locked behind a donation."
   }
  ]
 },
 {
  "title": "Accessibility and display",
  "blocks": [
   {
    "list": [
     "The hamburger button opens and closes the menu at any window size; on narrow windows the menu overlays the content with a scrim.",
     "A Back button appears after you move between sections.",
     "Reduce motion is available in the menu and also follows your system reduced-motion preference.",
     "Large text is available in the menu. Text wraps instead of overflowing, and tables scroll horizontally on narrow windows rather than squeezing text.",
     "All controls are reachable by keyboard with a visible focus outline, and dialogs can be closed with Escape."
    ]
   }
  ]
 },
 {
  "title": "Troubleshooting",
  "blocks": [
   {
    "list": [
     "Search finds nothing: the local package lists may be empty or old. Refresh the lists in Updates, then search again.",
     "\"Administrator prompt is not available\": your system has no pkexec. PackageForge will not fall back to a silent privileged command. Run the exact command shown, in a terminal, if you agree with it.",
     "Authorization was cancelled: nothing was changed. Create the preview again when you are ready.",
     "A plan expired: previews last five minutes on purpose. Create a new preview so the current system state is simulated again.",
     "Simulation failed: the system tools could not plan the change, often because of held or broken packages. PackageForge creates no plan in that case. Read the message shown, fix the underlying package state with your usual tools, then retry.",
     "Another package tool is running: system package tools lock the database. Close the other tool or wait for it to finish, then refresh."
    ]
   }
  ]
 },
 {
  "title": "Limitations",
  "blocks": [
   {
    "list": [
     "PackageForge works with Debian-style package systems (Ubuntu and relatives). It does not manage other package formats or application stores.",
     "Update and search information is only as fresh as the local package lists.",
     "Installed sizes come from package metadata and are approximate.",
     "Builds are unsigned; no trusted Linux signing identity is claimed. Verify the published SHA256 checksums before installing.",
     "PackageForge is a helper, not a replacement for backups. Before large removals or upgrades, make sure you have a way back."
    ]
   }
  ]
 },
 {
  "title": "License and credit",
  "blocks": [
   {
    "p": "Proprietary A.R.J License. See LICENSE. A verified bug reporter may opt in to be credited by chosen display name and GitHub profile as a development contributor; A.R.J remains the owner. See CONTRIBUTING.md and CONTRIBUTORS.md."
   }
  ]
 },
 {
  "title": "Closing the app and unsaved changes",
  "blocks": [
   {
    "p": "Closing the PackageForge window always asks Stay or Exit first, so the app never closes by accident from its main screen. The question is stronger when there are unsaved changes or work is running, and choosing Stay leaves everything untouched. Moving between views is immediate. If a package operation (apt/pkexec) is running, the exit question warns that stopping it mid-transaction can leave packages needing repair. After you confirm Exit, PackageForge stops its own helper processes and waits for cleanup, so no zombie or orphaned processes are left behind. Your saved data and settings are preserved."
   }
  ]
 }
];
