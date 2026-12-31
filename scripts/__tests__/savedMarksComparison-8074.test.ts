// CIV-8074: the all-agency comparison, run as the GitHub job runs it, fails on a saved steady number the card code no longer gives.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import translink410 from '../../shared/__tests__/fixtures/translink-410-weekday.json';
import cta35 from '../../shared/__tests__/fixtures/cta-35-weekday.json';
import { saveCardMarks } from '../../pipeline/saveCardMarks';

type F = { geometry: { type: string }; properties: Record<string, unknown> };
const root = mkdtempSync(join(tmpdir(), 'marks-8074-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** A dry run's agency files: TransLink 410 has a steady number (midday, every 15 min), CTA 35 has none. */
function side(name: string, saves: boolean, midday?: number): string {
  const dir = join(root, name);
  mkdirSync(dir);
  for (const [slug, fixture] of [['translink', translink410], ['cta', cta35]] as const) {
    const features = structuredClone(fixture.features) as unknown as F[];
    if (saves) saveCardMarks(features);
    const steady = features.find(f => f.properties.steadyRowHeadwayByPeriod)?.properties.steadyRowHeadwayByPeriod as Record<string, number> | undefined;
    if (midday != null && steady) steady.midday = midday;
    writeFileSync(join(dir, `${slug}.json`), JSON.stringify({ type: 'FeatureCollection', features }));
  }
  return dir;
}
const now = side('now', true), stale = side('stale', true, 10), without = side('without', false);

function compare(base: string, parts: number) {
  const out = join(root, `out-${parts}`);
  const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/audit/compare-dry-runs.ts', `--base=${base}`, `--change=${now}`, '--base-src=.', `--parts=${parts}`, `--out=${out}.md`, `--json=${out}.json`], { encoding: 'utf8' });
  return { status: run.status, summary: readFileSync(`${out}.md`, 'utf8'), diffs: (JSON.parse(readFileSync(`${out}.json`, 'utf8')) as { diffs: unknown[] }).diffs };
}

describe.each([1, 2])('CIV-8074: the comparison run in %i part(s)', parts => {
  it('fails and names the row when a saved number would overstate service', () => {
    const { status, summary } = compare(stale, parts);
    expect(status).toBe(1);
    expect(summary).toMatch(/\*\*Failed:\*\* saved card numbers: 1 removed or made longer[\s\S]*translink .*410.*midday: every 10 min -> every 15 min/);
  }, 60_000);

  it('passes, and says it looked, when none would', () => {
    const { status, summary } = compare(now, parts);
    expect(status).toBe(0);
    expect(summary).toContain('Saved card numbers: none removed or made longer');
  }, 60_000);

  it('reports no change for a release that only starts saving its marks', () => {
    const { status, diffs } = compare(without, parts);
    expect(status).toBe(0);
    expect(diffs).toEqual([]);
  }, 60_000);
});
