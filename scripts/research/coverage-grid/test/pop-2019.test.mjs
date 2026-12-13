import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { planPop2019 } from '../src/pop-2019-plan.mjs';
import { POP_2019_RULE, WALKING_SPEED_MPS, loadPop2019Terms } from '../src/pop-2019-terms.mjs';

const catalog = JSON.parse(await readFile(new URL('../catalog/pop-2019-feeds.json', import.meta.url), 'utf8'));
const index = JSON.parse(await readFile(new URL('../../../../public/data/index.json', import.meta.url), 'utf8'));

test('the terms: a 10-minute walk at the Pop Study speed is 840 m; every 15 across the 07:00-19:00 window', async () => {
  const t = await loadPop2019Terms();
  assert.equal(t.walkMinutes * 60 * WALKING_SPEED_MPS, t.walkMetres);
  assert.equal(Math.round(t.walkMetres), 840);
  assert.deepEqual([t.window.key, t.window.startMin / 60, t.window.endMin / 60], ['frequentServiceWindow', 7, 19]);
  assert.equal(t.rule, POP_2019_RULE);
  assert.equal(t.rule, 'window-frequent');
});

test('the catalog: 60 two-snapshot feeds plus every History agency, smoke agencies readable', async () => {
  const history = JSON.parse(await readFile(new URL('../../../../shared/data/history-agencies.json', import.meta.url), 'utf8')).slugs;
  assert.equal(catalog.twoSnapshot.length, 60);
  assert.deepEqual(Object.keys(catalog.feeds).sort(), [...new Set([...catalog.twoSnapshot, ...history])].sort());
  for (const s of catalog.smoke) assert.ok(['url', 'history'].includes(catalog.feeds[s].source), s);
});

test('the plan: smoke runs its agencies by state or province; full names feeds still without a file', () => {
  const smoke = planPop2019(catalog, index, 'smoke');
  assert.deepEqual(smoke.unresolved, []);
  assert.deepEqual(smoke.areas.map(a => a.area), ['California', 'Nova Scotia', 'Ontario']);
  const full = planPop2019(catalog, index, 'full');
  assert.equal(full.agencies.length, Object.keys(catalog.feeds).length);
  assert.deepEqual(full.unresolved, Object.entries(catalog.feeds).filter(([, f]) => !(f.source === 'history' || (f.source === 'url' && f.url))).map(([s]) => s).sort());
});
