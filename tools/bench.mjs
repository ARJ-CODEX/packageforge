/* Rust-first measurement for PackageForge by A.R.J.
   Compares the bundled Rust scanner (spawn + work, as the app runs it)
   against the equivalent Node implementation in the main process, on the
   real system data: /var/cache/apt/archives and /var/lib/dpkg/status.
   Run: node tools/bench.mjs [iterations] */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const bin = path.join(root, 'bin', 'packageforge-scan');
const N = Math.max(5, Math.min(200, Number(process.argv[2]) || 30));
const CACHE_DIR = '/var/cache/apt/archives';
const STATUS = '/var/lib/dpkg/status';

function timeIt(label, fn) {
  fn(); // warm up
  const samples = [];
  let result;
  for (let i = 0; i < N; i++) {
    const t0 = process.hrtime.bigint();
    result = fn();
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  samples.sort((a, b) => a - b);
  const median = samples[Math.floor(samples.length / 2)];
  console.log(`${label}: median ${median.toFixed(2)} ms, min ${samples[0].toFixed(2)} ms, max ${samples[samples.length - 1].toFixed(2)} ms (n=${N})`);
  return { median, result };
}

function nodeCache() {
  const rows = [];
  for (const name of fs.readdirSync(CACHE_DIR)) {
    if (!name.endsWith('.deb')) continue;
    const m = fs.lstatSync(path.join(CACHE_DIR, name));
    if (!m.isFile() || m.isSymbolicLink()) continue;
    rows.push({ name, bytes: m.size, mtimeMs: Math.round(m.mtimeMs) });
  }
  rows.sort((a, b) => b.bytes - a.bytes);
  return { files: rows.length, bytes: rows.reduce((a, r) => a + r.bytes, 0) };
}
function rustCache() {
  const r = spawnSync(bin, ['cache', CACHE_DIR], { encoding: 'utf8' });
  const lines = r.stdout.trim().split('\n').filter(Boolean);
  return JSON.parse(lines[lines.length - 1]);
}
function nodeStatus() {
  const text = fs.readFileSync(STATUS, 'utf8');
  let installed = 0, residual = 0, totalKiB = 0, si = false, sr = false, sk = 0;
  const flush = () => {
    if (si) { installed++; totalKiB += sk; } else if (sr) residual++;
    si = sr = false; sk = 0;
  };
  for (const line of text.split('\n')) {
    if (!line) flush();
    else if (line.startsWith('Status: ')) {
      si = line === 'Status: install ok installed';
      sr = line === 'Status: deinstall ok config-files';
    } else if (line.startsWith('Installed-Size: ')) sk = Number(line.slice(16)) || 0;
  }
  flush();
  return { installed, residual, totalKiB };
}
function rustStatus() {
  const r = spawnSync(bin, ['status', STATUS], { encoding: 'utf8' });
  return JSON.parse(r.stdout.trim());
}

console.log(`PackageForge Rust measurement, ${new Date().toISOString()}`);
console.log(`cache dir: ${CACHE_DIR}, status file: ${STATUS} (${fs.statSync(STATUS).size} bytes)`);
const nc = timeIt('Node cache scan ', nodeCache);
const rc = timeIt('Rust cache scan ', rustCache);
console.log('  results:', JSON.stringify(nc.result), JSON.stringify(rc.result));
const ns = timeIt('Node status parse', nodeStatus);
const rs = timeIt('Rust status parse', rustStatus);
console.log('  results:', JSON.stringify(ns.result), JSON.stringify(rs.result));
async function nodeCacheAsync() {
  const names = await fs.promises.readdir(CACHE_DIR);
  let bytes = 0, files = 0;
  await Promise.all(names.filter(n => n.endsWith('.deb')).map(async n => {
    const m = await fs.promises.lstat(path.join(CACHE_DIR, n));
    if (m.isFile() && !m.isSymbolicLink()) { files++; bytes += m.size; }
  }));
  return { files, bytes };
}
await nodeCacheAsync();
const asyncSamples = [];
for (let i = 0; i < N; i++) {
  const t0 = process.hrtime.bigint();
  await nodeCacheAsync();
  asyncSamples.push(Number(process.hrtime.bigint() - t0) / 1e6);
}
asyncSamples.sort((a, b) => a - b);
const asyncMedian = asyncSamples[Math.floor(asyncSamples.length / 2)];
console.log(`Node cache scan (async, non-blocking): median ${asyncMedian.toFixed(2)} ms (n=${N})`);
console.log(`cache speedup vs async Node (Node/Rust median): ${(asyncMedian / rc.median).toFixed(2)}x`);
console.log(`cache speedup vs sync Node (Node/Rust median): ${(nc.median / rc.median).toFixed(2)}x`);
console.log(`status speedup (Node/Rust median): ${(ns.median / rs.median).toFixed(2)}x`);
