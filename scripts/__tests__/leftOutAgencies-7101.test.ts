import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderSummary } from '../audit/compare-dry-runs';
import { agencyList, dryRunLine, leftOutAgencies, NEVER_REFRESHED, NOT_IN_REPORT } from '../audit/leftOutAgencies';
import { NOT_ON_SITE_REASON } from '../../pipeline/reprocessArgs';

const older = (end: string) => ({ status: 'refused', reason: `source zip service ends ${end}, older than the live data's 20270102` });
const report = { agencies: [
  { slug: 'ripta', status: 'processed' }, { slug: 'ttc', ...older('20261221') }, { slug: 'yrt', ...older('20261219') },
  { slug: 'roam', status: 'refused', reason: 'release diff gate: line-lost: 1 line live has is gone (12) (pass --allow roam:line-lost after review)' },
  { slug: 'gost', status: 'skipped', reason: NOT_ON_SITE_REASON }, { slug: 'cta', status: 'processed' },
] };

describe('the dry-run report names every agency it left out (CIV-7101)', () => {
  const leftOut = leftOutAgencies(report, { agencies: report.agencies.map(a => (a.slug === 'cta' ? { slug: 'cta', status: 'failed', reason: 'out of memory' } : a)) }, new Set(['ripta']));

  it('each with its reason, whichever side it is missing from, and none the site does not show', () => {
    expect(leftOut.map(a => a.slug)).toEqual(['cta', 'roam', 'ttc', 'yrt']);
    expect(leftOut[0].reason).toBe('out of memory');
  });
  it('the first line says it is not every agency, and groups the names by reason', () => {
    const first = renderSummary([], { compared: 1, leftOut }).split('\n')[2];
    expect(first).toBe("**Not every agency: 1 of 5 compared, 4 left out.** source zip service ends, older than the live data's (2): ttc, yrt. held by the release gate (line-lost) (1): roam. out of memory (1): cta.");
  });
  it('says nothing of the kind when every agency was compared', () => {
    expect(renderSummary([], { compared: 5, leftOut: [] })).not.toContain('Not every agency');
  });
});

describe('a count taken from a dry run names every public agency the run did not build (CIV-8059)', () => {
  const onSite = new Set(['ripta', 'ttc', 'cta', 'siskiyou', 'metz']);
  const run = { agencies: [{ slug: 'ripta', status: 'processed' }, { slug: 'ttc', ...older('20261221') }, { slug: 'cta', status: 'processed' },
    { slug: 'gost', status: 'skipped', reason: NOT_ON_SITE_REASON }, { slug: 'metz', status: 'skipped', reason: NOT_ON_SITE_REASON }] };

  it('one in config that the run says nothing about, and one it set aside as not on the site', () => {
    const reasons = Object.fromEntries(leftOutAgencies(null, run, new Set(['ripta', 'cta']), onSite).map(a => [a.slug, a.reason]));
    expect(reasons).toEqual({ ttc: expect.stringMatching(/older than the live data/), siskiyou: NOT_IN_REPORT, metz: NEVER_REFRESHED });
  });

  it('gives only the number when a run of a few named agencies leaves out hundreds', () => {
    const many = new Set(Array.from({ length: 250 }, (_, i) => `a${i}`));
    expect(renderSummary([], { compared: 1, leftOut: leftOutAgencies(null, null, new Set(['ripta']), many) })).toContain(`250 left out.** ${NOT_IN_REPORT} (250).`);
  });

  it('knows the public agencies from config, and counts the rest apart', () => {
    const { onSite: real, others } = agencyList();
    expect(real.has('ttc') && real.has('coast-transit-ms')).toBe(true);
    expect(real.has('siskiyou')).toBe(false);
    expect(others).toBeGreaterThan(0);
  });

  it('is the last thing a cloud job that reads a dry run says, whatever the job printed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'left-out-8059-'));
    try {
      const at = join(dir, '77');
      for (const d of ['change/stop-edges', 'report-change/derived-reprocess']) mkdirSync(join(at, d), { recursive: true });
      for (const f of ['ripta.json', 'cta.json', 'gost.json', 'stop-edges/ttc-stop-edges.json']) writeFileSync(join(at, 'change', f), '{}');
      writeFileSync(join(at, 'report-change/derived-reprocess/report.json'), JSON.stringify(run));
      const line = dryRunLine(at, { onSite, others: 1 });
      expect(line).toMatch(/^Dry run 77: Not every agency: 2 of 5 built, 3 left out\. /);
      for (const slug of ['ttc', 'siskiyou', 'metz']) expect(line).toContain(slug);
      expect(line).toContain("Atlas has 1 more agency that the public site doesn't show");
      const r = spawnSync(process.execPath, ['--import', 'tsx', resolve('scripts/audit/leftOutAgencies.ts'), at], { encoding: 'utf8' });
      expect(r).toMatchObject({ status: 0, stdout: expect.stringMatching(/^Dry run 77: Not every agency: 2 of \d{3} built/) });
      writeFileSync(join(at, 'report-change/derived-reprocess/report.json'), JSON.stringify({ agencies: run.agencies.filter(a => a.status === 'processed') }));
      expect(dryRunLine(at, { onSite: new Set(['ripta', 'cta']), others: 2 })).toMatch(/^Dry run 77: all 2 public agencies are in it\. Atlas has 2 more/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
    expect(readFileSync('scripts/ops/cloud-job.sh', 'utf8')).toMatch(/^\s+said=\$\(node_modules\/\.bin\/tsx scripts\/audit\/leftOutAgencies\.ts "\$dry"/m);
  });
});
