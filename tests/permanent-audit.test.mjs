import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('permanent audit: execute claim is in main, before plan consumption', () => {
  const main = read('main.js');
  const claim = main.indexOf('if (executeBusy)');
  const consume = main.indexOf('record.used = true');
  assert.ok(claim > -1 && consume > claim, 'claim must precede plan consumption');
  assert.match(main, /busy: true/);
});
