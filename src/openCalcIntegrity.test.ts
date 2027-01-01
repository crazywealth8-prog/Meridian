import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('bundled OpenCalc 991-EX simulator is self-contained locally with zero external reference links', () => {
  const simPath = path.resolve(process.cwd(), 'public/opencalc-991ex.html');
  assert.equal(fs.existsSync(simPath), true, 'public/opencalc-991ex.html must exist');
  const html = fs.readFileSync(simPath, 'utf8');
  assert.match(html, /data-model="fx-991ex"/);
  assert.doesNotMatch(html, /nafis\.is-a\.dev/i);
  assert.doesNotMatch(html, /opencalc-eta\.vercel\.app/i);

  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  assert.match(indexHtml, /src="\/opencalc-991ex\.html"/);
  assert.doesNotMatch(indexHtml, /nafis\.is-a\.dev/i);
});
