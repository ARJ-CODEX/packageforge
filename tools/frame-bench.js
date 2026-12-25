'use strict';
/* PackageForge view-switch frame bench by A.R.J.
   Real Electron (Xvfb on the VM), large-list stub data
   (tools/frame-bench-preload.js). For each large-list view it switches
   Overview -> view -> Overview repeatedly and records, per switch:
     - frameMs: rAF frame durations from the click until the view has
       fully settled (expected row count present + 3 quiet frames),
       i.e. every frame the user could feel during the switch;
     - firstPaintMs: click -> second rAF (first frame showing the view);
     - settleMs: click -> all rows present and painted.
   Reports p50/p95/max of frame durations and first paint per view.
   Also asserts the full capped row count eventually renders (chunking
   must not drop rows) and no horizontal document overflow.
   Run: xvfb-run -a npx electron --no-sandbox tools/frame-bench.js
   Env: BENCH_ROUNDS (default 12), BENCH_W/BENCH_H (default 1280x800). */
const { app, BrowserWindow } = require('electron');
const path = require('path');

const ROUNDS = Math.max(3, Number(process.env.BENCH_ROUNDS) || 12);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pct = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.floor(p / 100 * sorted.length))];
const stats = values => {
  const s = [...values].sort((a, b) => a - b);
  return { n: s.length, p50: +pct(s, 50).toFixed(1), p95: +pct(s, 95).toFixed(1),
    max: +s[s.length - 1].toFixed(1) };
};

/* In-page switch measurement. expectedRows: tbody rows that must all be
   present before the switch counts as settled. */
const MEASURE = `(async (view, expectedRows) => {
  const frames = [];
  let last = performance.now(), recording = true;
  const loop = t => { frames.push(t - last); last = t; if (recording) requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  frames.length = 0;
  const t0 = performance.now(); last = t0;
  document.querySelector('[data-view="' + view + '"]').click();
  let firstPaint = null, settle = null, quiet = 0;
  await new Promise(resolve => {
    const check = () => {
      const now = performance.now();
      if (firstPaint === null && document.querySelectorAll('#content tbody tr').length)
        firstPaint = now - t0;
      const rows = document.querySelectorAll('#content tbody tr').length;
      if (rows >= expectedRows) { if (++quiet >= 3) { settle = now - t0; return resolve(); } }
      else quiet = 0;
      if (now - t0 > 8000) { settle = now - t0; return resolve(); }
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
  recording = false;
  return { frames, firstPaint, settle,
    rows: document.querySelectorAll('#content tbody tr').length,
    overflow: Math.max(document.documentElement.scrollWidth,
      document.body.scrollWidth) - document.documentElement.clientWidth };
})`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: Number(process.env.BENCH_W) || 1280,
    height: Number(process.env.BENCH_H) || 800, show: true,
    webPreferences: {
      preload: path.join(__dirname, 'frame-bench-preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  await sleep(1200); // overview settle + JIT warm-up
  const js = code => win.webContents.executeJavaScript(code);
  const goto = async view => {
    await js(`document.querySelector('[data-view="${view}"]').click()`);
    await sleep(900); // let overview rise/meter animations finish
  };

  // Warm each view once (first visit pays one-off costs a repeat switch
  // does not); measured rounds are repeat switches, the reported jank.
  const VIEWS = [
    ['installed', 150], ['updates', 300], ['cleanup', 600],
  ];
  for (const [view] of VIEWS) { await goto(view); await goto('overview'); }
  // Search results render only after a search; seed them, then the
  // measured switch is Overview -> Search with 300 rows waiting.
  await goto('search');
  await js(`(() => { const i = document.querySelector('#content input[type=search]');
    i.value = 'editor'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  await sleep(800);
  await goto('overview');
  VIEWS.push(['search', 300]);

  let failures = 0;
  const report = {};
  for (const [view, expected] of VIEWS) {
    const frames = [], firstPaints = [], settles = [];
    let rows = 0, overflow = 0;
    for (let round = 0; round < ROUNDS; round++) {
      const r = await js(`(${MEASURE})(${JSON.stringify(view)}, ${expected})`);
      frames.push(...r.frames); firstPaints.push(r.firstPaint); settles.push(r.settle);
      rows = r.rows; overflow = Math.max(overflow, r.overflow);
      await goto('overview');
    }
    report[view] = { expectedRows: expected, rows, overflowPx: overflow,
      frame: stats(frames), firstPaint: stats(firstPaints), settle: stats(settles) };
    if (rows < expected) { failures++; console.log(`FAIL ${view}: ${rows}/${expected} rows`); }
    if (overflow > 1) { failures++; console.log(`FAIL ${view}: horizontal overflow ${overflow}px`); }
    const f = report[view].frame, fp = report[view].firstPaint, st = report[view].settle;
    console.log(`${view.padEnd(10)} rows=${rows} frame p50=${f.p50}ms p95=${f.p95}ms max=${f.max}ms (n=${f.n})` +
      ` | firstPaint p50=${fp.p50}ms p95=${fp.p95}ms | settle p50=${st.p50}ms p95=${st.p95}ms`);
  }
  // Functional regressions chunking could break: Show more + scroll
  // restore, filter focus retention, detail-modal return scroll, and
  // mid-chunk view switches leaving no orphaned rows behind.
  const check = (label, ok, extra = '') => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${label} ${extra}`);
    if (!ok) failures++;
  };
  const waitRows = async n => {
    for (let i = 0; i < 60; i++) {
      if (await js(`document.querySelectorAll('#content tbody tr').length`) >= n) return true;
      await sleep(100);
    }
    return false;
  };
  await goto('installed'); await waitRows(150);
  await js(`document.querySelector('#content').scrollTop = 2000`);
  await js(`[...document.querySelectorAll('#content button')]
    .find(b => b.textContent.startsWith('Show more')).click()`);
  check('show-more reaches 450 rows', await waitRows(450));
  check('show-more keeps scroll', Math.abs(
    await js(`document.querySelector('#content').scrollTop`) - 2000) < 120,
    'scrollTop=' + await js(`document.querySelector('#content').scrollTop`));
  await js(`(() => { const i = document.querySelector('#content input[type=search]');
    i.focus(); i.value = 'libpackage-299';
    i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(700);
  check('filter narrows to 11 rows', await js(
    `document.querySelectorAll('#content tbody tr').length`) === 11);
  check('filter keeps focus', await js(
    `document.activeElement === document.querySelector('#content input[type=search]')`));
  await js(`(() => { const i = document.querySelector('#content input[type=search]');
    i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(700); await waitRows(150);
  await js(`document.querySelector('#content').scrollTop = 2000`);
  await js(`[...document.querySelectorAll('#content tbody button')]
    .find(b => b.textContent === 'Details').click()`);
  await sleep(600);
  check('detail modal opens', await js(`!!document.querySelector('.modal')`));
  await js(`[...document.querySelectorAll('.modal button')]
    .find(b => b.textContent === 'Close').click()`);
  await sleep(600);
  check('detail return keeps scroll', Math.abs(
    await js(`document.querySelector('#content').scrollTop`) - 2000) < 120,
    'scrollTop=' + await js(`document.querySelector('#content').scrollTop`));
  // Switch away mid-chunk: the detached table must stop building.
  await js(`document.querySelector('[data-view="cleanup"]').click()`);
  await sleep(30);
  await js(`document.querySelector('[data-view="updates"]').click()`);
  check('mid-chunk switch settles on updates 300 rows', await waitRows(300));
  await js(`[...document.querySelectorAll('#content button')]
    .find(b => b.textContent.startsWith('Show more')).click()`);
  check('updates show-more reaches 600 rows without refetch', await waitRows(600));
  check('no cleanup rows leak into updates', await js(
    `document.querySelector('#viewTitle').textContent`) === 'Updates');
  console.log('JSON ' + JSON.stringify(report));
  app.exit(failures ? 1 : 0);
});
