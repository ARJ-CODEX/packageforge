'use strict';
/* PackageForge frame-bench stub by A.R.J: large realistic lists so view
   switches can be frame-measured offline (no apt/dpkg access). Sizes are
   the render caps the real views can hit: Installed shows 150 of a few
   thousand, Updates first render 300 of 800, Cleanup at 300 orphans + 300
   residual, Search at 300. */
const { contextBridge } = require('electron');
const lists = { listCount: 42, newestMs: Date.now() - 3600000 };
const pkg = i => ({
  name: 'libpackage-' + i + '-amd64',
  version: '1:2.3.' + (i % 97) + '-1ubuntu2.' + (i % 13),
  sizeBytes: 1024 * (500 + ((i * 7919) % 90000)),
  summary: 'Runtime library and tools for component ' + i + ' of the system',
  section: 'libs', installed: true, residualConfig: false,
  mark: i % 3 ? 'auto' : 'manual', held: i % 211 === 0, protected: i % 307 === 0,
});
const installed = Array.from({ length: 3000 }, (_, i) => pkg(i));
const updates = Array.from({ length: 800 }, (_, i) => ({
  name: 'libpackage-' + i + '-amd64', suite: 'noble-updates/main',
  fromVersion: '1:2.3.' + (i % 97) + '-1ubuntu2', version: '1:2.3.' + (i % 97) + '-1ubuntu3',
}));
const searchRows = Array.from({ length: 300 }, (_, i) => ({
  name: 'editor-plugin-' + i, summary: 'Editor extension package number ' + i,
  sizeBytes: 2048 * (100 + i), installed: i % 4 === 0,
  installedVersion: i % 4 === 0 ? '3.1.0-2' : null,
}));
contextBridge.exposeInMainWorld('packageForge', {
  reportExitState: () => {},
  overview: async () => ({ ok: true, data: {
    queryOk: true, marksOk: true, updatesOk: true, pkexecAvailable: true,
    rebootRequired: false,
    summary: { installedCount: 3000, manualCount: 900, autoCount: 2100,
      totalSizeBytes: 9876543210, heldCount: 14, residualCount: 320 },
    upgradableCount: 800,
    cache: { totalBytes: 123456789, fileCount: 210 },
    osName: 'Ubuntu 24.04 LTS', kernel: '6.8.0-45-generic',
    arch: 'amd64', hostname: 'bench', lists, oldKernels: [],
    largest: installed.slice(0, 8).map(p => ({ name: p.name, sizeBytes: p.sizeBytes })),
  } }),
  installed: async () => ({ ok: true, packages: installed }),
  search: async () => ({ ok: true, lists, truncated: true, rows: searchRows }),
  detail: async name => ({ ok: true, found: true, record: pkg(1),
    stanza: { version: '1.0', arch: 'amd64', section: 'libs' },
    policy: { installed: '1.0', candidate: '1.0' }, reverseDepends: [] }),
  updates: async () => ({ ok: true, data: { lists, updates } }),
  cleanup: async () => ({ ok: true, data: {
    orphans: installed.slice(0, 400), orphanBytes: 98765432, simulationError: '',
    residual: installed.slice(400, 800).map(p => ({ ...p, installed: false, residualConfig: true })),
    cache: { fileCount: 210, totalBytes: 123456789,
      files: [{ name: 'a_1.0_amd64.deb', bytes: 987654 }] },
    oldKernels: [], runningKernel: '6.8.0-45-generic',
  } }),
  upgradeSimulation: async () => ({ ok: true, data: { simulation: { summary: {
    upgraded: 800, newlyInstalled: 12, toRemove: 3, notUpgraded: 9 } } } }),
  history: async () => ({ ok: true, entries: Array.from({ length: 40 }, (_, i) => ({
    startDate: '2026-12-' + String(1 + (i % 28)).padStart(2, '0') + '  04:00:00',
    changes: [{ kind: 'Upgrade',
      packages: Array.from({ length: 30 }, (_, j) => ({ name: 'libpackage-' + (i * 30 + j) })) }],
  })) }),
  planCreate: async () => ({ ok: false, error: 'bench stub' }),
  planExecute: async () => ({ ok: true }),
  exportReport: async () => ({ ok: true, path: '/tmp/report.txt' }),
  openHomepage: async () => {},
});
