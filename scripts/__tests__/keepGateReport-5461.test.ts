/**
 * CIV-5461 (Strategy's CIV-5454 review): the release-gate report was uploaded only for no-write runs, so a write run's
 * holds lost their evidence. A write run now keeps the report and every agency's outcome for 90 days.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { REFRESH_RESULT_PATH } from '../../pipeline/dataRefreshMarker';

type Step = { name?: string; if?: string; uses?: string; with?: { path?: string; 'retention-days'?: number } };

describe('a write refresh keeps its gate report (CIV-5461)', () => {
  const wf = load(readFileSync(join(process.cwd(), '.github/workflows/refresh-feeds.yml'), 'utf8')) as { jobs: Record<string, { steps?: Step[] }> };
  const step = Object.values(wf.jobs).flatMap(j => j.steps ?? []).find(s => s.name === 'Keep the release-gate report and agency outcomes')!;
  it('uploads on every write run, for 90 days', () => {
    expect(step.uses).toMatch(/^actions\/upload-artifact@/);
    expect(step.if).toContain("always()");
    expect(step.if).toContain("env.MODE == 'write'");
    expect(step.with?.['retention-days']).toBe(90);
  });
  it('holds the gate report folder and the per-agency outcome file refresh writes', () => {
    const paths = step.with!.path!.trim().split('\n').map(p => p.trim());
    expect(paths).toContain('tmp/release-diff');
    expect(REFRESH_RESULT_PATH.endsWith(paths.find(p => p.endsWith('.json'))!)).toBe(true);
  });
});
