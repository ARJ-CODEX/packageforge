import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const root = path.join(import.meta.dirname, '..');
const { runChild } = require('../run-child.js');

/* Similar-bugs audit 2026-12-17 (GameBoostForge MiniMax patterns). */

async function assertDead(pid) {
  for (let i = 0; i < 40; i++) {
    try { process.kill(pid, 0); } catch { return; }
    await new Promise(r => setTimeout(r, 50));
  }
  assert.fail(`grandchild ${pid} is still alive (orphaned)`);
}
const GRANDCHILD = `
  const { spawn } = require('child_process');
  const g = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { stdio: 'inherit' });
  console.log(g.pid);
`;

test('spawn: timeout kills the whole tree, grandchild holding pipes cannot hang the wrapper', async () => {
  const started = Date.now();
  const r = await runChild(process.execPath, ['-e', GRANDCHILD + 'setTimeout(() => {}, 10000);'],
    { timeoutMs: 3000 });
  assert.ok(Date.now() - started < 9000, 'wrapper settled promptly');
  assert.ok(Number(r.out.trim()) > 1, `grandchild pid reported: ${r.out}`);
  assert.equal(r.timedOut, true);
  assert.equal(r.code, -1);
  await assertDead(Number(r.out.trim()));
});

test('spawn: parent exit with grandchild holding stdout settles and kills the grandchild', async () => {
  const started = Date.now();
  const r = await runChild(process.execPath,
    ['-e', GRANDCHILD + 'g.unref();'], { timeoutMs: 15000 });
  assert.ok(Date.now() - started < 9000, 'did not wait for the grandchild pipe');
  assert.equal(r.code, 0);
  await assertDead(Number(r.out.trim()));
});

test('spawn: normal output and exit code are preserved', async () => {
  const r = await runChild(process.execPath, ['-e', 'console.log("hello"); process.exit(3);'],
    { timeoutMs: 5000 });
  assert.equal(r.code, 3);
  assert.equal(r.out, 'hello\n');
});

test('CSP: style-src self stays strict and no inline style attributes remain', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /style-src 'self'/);
  assert.doesNotMatch(html, /unsafe-inline/);
  for (const f of ['app.js', 'guide.js', 'index.html']) {
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    assert.doesNotMatch(text, /\sstyle="/, `${f} must not use inline style attributes (blocked by CSP)`);
  }
});

test('CSP bars: transform is set through CSSOM (allowed), never an inline style attribute', () => {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(app, /fill\.style\.transform =/);
});

test('read-back verification checks every planned package, not only the first', () => {
  const core = require('../core.js');
  const state = { packages: [
    { name: 'alpha', installed: false }, { name: 'beta', installed: true },
    { name: 'gamma', installed: true }] };
  const r = core.verifyPlanOutcome(
    { action: 'remove', packages: ['alpha', 'beta', 'gamma'] }, null, state);
  assert.equal(r.verified, false);
  assert.equal(r.checked, 3);
  assert.equal(r.failures.length, 2);
  const ok = core.verifyPlanOutcome({ action: 'install', packages: ['beta', 'gamma'] }, null, state);
  assert.equal(ok.verified, true); assert.equal(ok.checked, 2);
  const auto = core.verifyPlanOutcome({ action: 'autoremove', packages: [] },
    { remove: [{ name: 'alpha' }, { name: 'beta' }] }, state);
  assert.equal(auto.verified, false); assert.equal(auto.checked, 2);
  assert.equal(core.verifyPlanOutcome({ action: 'cache-clean', packages: [] }, null,
    { cacheFileCount: 2 }).verified, false);
  assert.equal(core.verifyPlanOutcome({ action: 'update', packages: [] }, null, {}).verified, null);
});
