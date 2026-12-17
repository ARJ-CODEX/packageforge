'use strict';
/* PackageForge overflow-audit stub by A.R.J: hostile long package names,
   versions, and oversized numbers so layout can be audited offline. */
const { contextBridge } = require('electron');
const LONG = 'averylongunbrokenlabelthatmustneveroverflowitsframe0123456789abcdef';
const VER = '1:2.3.4.5.6.7.8.9-123456789ubuntu1.2.3.4.5+' + LONG;
const HOSTILE = '<script>alert(1)</script>';
const lists = { listCount: 12345, newestMs: Date.now() - 30 * 86400000 };
const pkg = (name, extra = {}) => ({
  name, version: VER, sizeBytes: 123456789012, summary: 'Mock summary ' + LONG + ' ' + HOSTILE,
  section: 'universe/' + LONG, installed: true, residualConfig: false,
  mark: 'manual', held: true, protected: false, ...extra,
});
const packages = [
  pkg(LONG), pkg('lib' + LONG, { mark: 'auto', held: false }),
  pkg(HOSTILE, { residualConfig: true, installed: false }),
  pkg('mock-package', { protected: true }),
];
contextBridge.exposeInMainWorld('packageForge', {
  reportExitState: () => {},
  overview: async () => ({ ok: true, data: {
    queryOk: true, pkexecAvailable: false, rebootRequired: true,
    summary: { installedCount: 1234567, manualCount: 654321, autoCount: 987654,
      totalSizeBytes: 987654321098765, heldCount: 12345, residualCount: 6789 },
    upgradableCount: 123456,
    cache: { totalBytes: 123456789012, fileCount: 987654 },
    osName: 'Ubuntu 24.04.3 LTS ' + LONG, kernel: '6.8.0-123456789-' + LONG,
    arch: 'amd64', hostname: LONG + '-workstation', lists,
    oldKernels: [{ name: 'linux-image-' + LONG, version: VER, sizeBytes: 12345678901 }],
    largest: packages.map(p => ({ name: p.name, sizeBytes: p.sizeBytes })),
  } }),
  installed: async () => ({ ok: true, packages }),
  search: async () => ({ ok: true, lists, truncated: true, rows: [
    { name: LONG, summary: 'Search result ' + LONG, sizeBytes: 123456789012,
      installed: true, installedVersion: VER },
    { name: 'mock-editor-' + LONG, summary: HOSTILE, sizeBytes: 987654321,
      installed: false, installedVersion: null },
  ] }),
  detail: async name => ({ ok: true, found: true,
    record: pkg(name), stanza: {
      version: VER, arch: 'amd64', section: 'universe/' + LONG,
      installedSizeKiB: 123456789, downloadSizeBytes: 98765432101,
      maintainer: LONG + ' <' + LONG + '@example.invalid>',
      depends: 'libc6 (>= 2.38), lib' + LONG + ' (= ' + VER + '), ' + LONG,
      recommends: LONG + ', ' + LONG,
      description: 'Long description ' + LONG + ' ' + LONG + ' ' + HOSTILE,
    },
    policy: { installed: VER, candidate: VER + '.1' },
    reverseDepends: [LONG, 'lib' + LONG, HOSTILE],
  }),
  updates: async () => ({ ok: true, data: { lists, updates: [
    { name: LONG, suite: 'noble-updates/' + LONG, fromVersion: VER, version: VER + '.1' },
    { name: 'mock-package', suite: 'noble-security', fromVersion: '1.0', version: '1.1' },
  ] } }),
  cleanup: async () => ({ ok: true, data: {
    orphans: packages, orphanBytes: 987654321098, simulationError: 'Note ' + LONG,
    residual: [pkg(HOSTILE, { installed: false, residualConfig: true })],
    cache: { fileCount: 987654, totalBytes: 123456789012, files: [
      { name: LONG + '_' + VER + '_amd64.deb', bytes: 12345678901 },
      { name: 'mock_1.0_amd64.deb', bytes: 987654 },
    ] },
    oldKernels: [{ name: 'linux-image-' + LONG, version: VER, sizeBytes: 12345678901 }],
    runningKernel: '6.8.0-123456789-' + LONG,
  } }),
  upgradeSimulation: async () => ({ ok: true, data: { simulation: { summary: {
    upgraded: 123456, newlyInstalled: 654321, toRemove: 12345, notUpgraded: 98765 } } } }),
  history: async () => ({ ok: true, entries: [
    { startDate: '2026-12-17  04:00:00 ' + LONG, changes: [
      { kind: 'Upgrade', packages: [{ name: LONG }, { name: 'lib' + LONG }, { name: HOSTILE }] },
      { kind: 'Install', packages: [{ name: 'mock-package-' + LONG }] },
    ] },
  ] }),
  planCreate: async () => ({ ok: true, planId: 'stub', label: 'Mock change ' + LONG,
    packages: [LONG, 'lib' + LONG], warnings: ['Warning ' + LONG + ' ' + HOSTILE],
    simulation: { summary: { upgraded: 123456, newlyInstalled: 654321,
        toRemove: 12345, notUpgraded: 98765 },
      install: [{ name: LONG, toVersion: VER, fromVersion: VER }],
      remove: [{ name: 'lib' + LONG, fromVersion: VER }] },
    cacheInfo: { fileCount: 987654, totalBytes: 123456789012 },
    command: '/usr/bin/apt-get install --only-upgrade ' + LONG + ' ' + LONG,
    terminalCommand: 'apt-get install --only-upgrade ' + LONG + ' ' + LONG,
    pkexecAvailable: false, danger: true }),
  planExecute: async () => ({ ok: true }),
  exportReport: async () => ({ ok: true, path: '/home/user/' + LONG + '.txt' }),
  openHomepage: async () => {},
});
