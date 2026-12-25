/* PackageForge large-list render performance regressions by A.R.J.
   View switches into Installed/Updates/Cleanup/Search measured p95
   frame 33ms+ when every row (150-600) was built, laid out and painted
   in one synchronous pass. These tests pin the fix: lazy time-budgeted
   chunked row building, fixed table layout with a colgroup, and
   transform/opacity-only motion with no backdrop blur. Frame numbers
   themselves are re-measured in real Electron by tools/frame-bench.js
   (needs a display/Xvfb, so it is not part of `npm test`). */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');

test('large tables build rows lazily in time-budgeted rAF chunks', () => {
  assert.match(app, /function packageTable\(items, makeRow, options = \{\}\)/);
  assert.match(app, /ROW_CHUNK_BUDGET_MS = 6/);
  assert.match(app, /performance\.now\(\) - start > ROW_CHUNK_BUDGET_MS/);
  assert.match(app, /requestAnimationFrame\(\(\) => \{ if \(table\.isConnected\) addChunk\(\); \}\)/,
    'detached tables (view switch / re-render) must stop chunking');
  // No call site may pre-build every row before handing it to the table.
  assert.doesNotMatch(app, /packageTable\([^)]*\.map\(/,
    'rows must be created per chunk by makeRow, not mapped up front');
  for (const view of ['shown', 'res.rows', 'shownUpdates',
      'd.orphans.slice(0, 300)', 'd.residual.slice(0, 300)'])
    assert.ok(app.includes(`packageTable(${view}, p => {`), `chunked: ${view}`);
});

test('chunked tables reserve height and expose full row count to AT', () => {
  assert.match(app, /wrap\.style\.minHeight = `\$\{44 \+ items\.length \* 60\}px`/);
  assert.match(app, /aria-rowcount/);
  assert.match(app, /aria-rowindex/);
  // Deep scroll restore (detail return / Show more) still gets its rows
  // in the first chunk instead of landing on reserved blank space.
  assert.match(app, /initialRows: keepScroll/);
});

test('updates first render caps at 300 rows, Show more reuses data', () => {
  // A single ~500-row table hit a 65ms+ layout/paint longtask even
  // chunked; 300-row tables (Search/Cleanup) did not.
  assert.match(app, /updatesShown: 300/);
  assert.match(app, /if \(view === 'updates'\) state\.updatesShown = 300/);
  assert.match(app, /state\.updatesShown \+= 300; viewUpdates\(false, true, null, true\)/);
  assert.match(app, /reuse && state\.updatesData/);
});

test('fixed table layout with colgroup widths at every call site', () => {
  assert.match(css, /table\{[^}]*table-layout:fixed/);
  assert.match(app, /el\('colgroup'\)/);
  assert.equal((app.match(/widths: \[null,/g) || []).length, 5,
    'all five package tables pass column widths');
});

test('motion is transform/opacity only, no backdrop blur or filter', () => {
  assert.doesNotMatch(css, /backdrop-filter|blur\(|filter\s*:/);
  for (const decl of css.match(/transition:[^;}]+/g) || []) {
    // The desktop drawer still transitions margin so it pushes content
    // instead of overlaying it; every other transition is composited.
    if (decl.includes('margin')) continue;
    assert.doesNotMatch(decl, /width|height|background|color|filter|margin|padding|top|left/,
      `non-composited transition: ${decl}`);
  }
  // Meter bars scale instead of animating width (layout) per frame.
  assert.match(app, /fill\.style\.transform = `scaleX\(/);
  assert.doesNotMatch(app, /fill\.style\.width/);
  assert.match(css, /\.meter>i\{[^}]*transform-origin:left/);
});
