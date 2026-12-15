import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  credentialProblem, daysLeft, errorSpike, EXPIRY_WARN_DAYS, isoDay, loadCredentials, markerProblems,
  parseMetrics, problemMarker, RECORD_GRACE_MS, recordLine, releasesWithoutRecord, reportBody, SPIKE_MIN_ERRORS, type CredentialResult,
} from '../ops/health-check';
import { oneIssueAction } from '../ops/oneIssue';

// CIV-4710: the daily read-only health check (site errors + token expiries) and its one issue.
const NOW = Date.parse('2026-12-09T12:00:00Z');
const hour = (hoursAgo: number, count: number) => ({ timestamp: new Date(NOW - hoursAgo * 3_600_000).toISOString(), count });
const cred = (extra: Partial<CredentialResult> = {}): CredentialResult => ({ name: 'X_TOKEN', where: 'w', use: 'u', expires: null, expirySource: null, works: null, ...extra });

describe('site errors', () => {
  it('compares the last 24 hours with the daily average of the 7 days before', () => {
    const week = Array.from({ length: 7 * 24 }, (_, i) => hour(25 + i, 1)); // 24 a day
    expect(errorSpike([...week, hour(1, 30)], NOW)).toEqual({ last24h: 30, priorDailyAverage: 24, spike: false });
    expect(errorSpike([...week, hour(1, 72)], NOW).spike).toBe(true);
  });
  it('needs a floor of errors, so a quiet week going from 0 to a few is not a spike', () => {
    expect(errorSpike([hour(2, SPIKE_MIN_ERRORS - 1)], NOW).spike).toBe(false);
    expect(errorSpike([hour(2, SPIKE_MIN_ERRORS)], NOW).spike).toBe(true);
  });
  it('reads the Vercel CLI answer', () => {
    const json = JSON.stringify({ data: [{ timestamp: '2026-12-09T00:00:00.000Z', vercel_function_invocation_count_count: 3 }] });
    expect(parseMetrics(json)).toEqual([{ timestamp: '2026-12-09T00:00:00.000Z', count: 3 }]);
  });
});

describe('tokens', () => {
  it('flags a token refused, expired, or within 30 days of expiry', () => {
    expect(EXPIRY_WARN_DAYS).toBe(30);
    expect(daysLeft('2027-01-08', NOW)).toBe(30);
    expect(credentialProblem(cred({ expires: '2027-01-08' }), NOW)).toBe('X_TOKEN expires on 2027-01-08 (30 days left)');
    expect(credentialProblem(cred({ expires: '2027-01-09' }), NOW)).toBeNull();
    expect(credentialProblem(cred({ expires: '2026-12-01' }), NOW)).toBe('X_TOKEN expired on 2026-12-01');
    expect(credentialProblem(cred({ works: false, note: 'HTTP 401' }), NOW)).toBe('X_TOKEN was refused (HTTP 401)');
    expect(credentialProblem(cred(), NOW)).toBeNull(); // no expiry known, not checked: listed, not flagged
  });
  it('reads GitHub\'s expiry header as a date', () => {
    expect(isoDay('2027-03-01 00:00:00 -0500')).toBe('2027-03-01');
  });
  it('keeps every credential in the config with a known check and no value in it', () => {
    const list = loadCredentials();
    expect(new Set(list.map(c => c.name)).size).toBe(list.length);
    for (const c of list) {
      expect(['github-pat', 'cloudflare-token', 'r2-key', 'linear-key', 'mdb-refresh', 'anthropic-key', 'none']).toContain(c.check);
      expect(c.expires === null || /^\d{4}-\d{2}-\d{2}$/.test(c.expires), c.name).toBe(true);
    }
    expect(readFileSync('config/credential-expiries.json', 'utf8')).not.toMatch(/"(value|token|key)"\s*:/);
  });
});

describe('release change records (CIV-6026)', () => {
  const at = (hoursAgo: number) => new Date(NOW - hoursAgo * 3_600_000).toISOString();
  const history = [{ releaseId: 'r1', generatedAt: at(96) }, { releaseId: 'r2', generatedAt: at(72) }, { releaseId: 'r3', generatedAt: at(48) }, { releaseId: 'r4', generatedAt: at(24) }];
  it('names each kept release with no record, but not one whose predecessor is already pruned', () => {
    expect(releasesWithoutRecord(history, [], NOW)).toEqual(['r3', 'r4']);
    expect(releasesWithoutRecord(history, ['r3.json'], NOW)).toEqual(['r4']);
    expect(releasesWithoutRecord(history, ['r3.json', 'r4.json'], NOW)).toEqual([]);
  });
  it('gives a release that was just published time to have its record written', () => {
    const fresh = { releaseId: 'r5', generatedAt: new Date(NOW - RECORD_GRACE_MS + 1).toISOString() };
    expect(releasesWithoutRecord([...history, fresh], ['r4.json'], NOW)).toEqual([]);
  });
  it('says so in the report, and flags the records token when it is not set', () => {
    expect(recordLine(['r4'])).toBe('Release change records: none for r4.');
    expect(recordLine([])).toContain('every kept release has one');
    expect(credentialProblem(cred({ works: false, note: 'not set' }), NOW)).toBe('X_TOKEN is not set, so its job only warns and skips');
    expect(loadCredentials().find(c => c.name === 'ATLAS_INTERNAL_RECORDS_TOKEN')).toMatchObject({ check: 'github-pat', required: true });
  });
});

describe('the one issue', () => {
  it('opens on a problem, updates only when the problems change, closes when all is well', () => {
    const body = reportBody(['A'], 'not checked', [], NOW);
    expect(markerProblems(body)).toEqual(['A']);
    expect(markerProblems(problemMarker(['b', 'a']))).toEqual(['a', 'b']);
    const was = markerProblems(body);
    expect(oneIssueAction([], null)).toBe('none');
    expect(oneIssueAction(['A'], null)).toBe('open');
    expect(oneIssueAction(['A'], was)).toBe('none');
    expect(oneIssueAction(['A', 'B'], was)).toBe('update');
    expect(oneIssueAction([], was)).toBe('close');
  });
});

describe('the workflow (guard)', () => {
  const wf = readFileSync('.github/workflows/health-check.yml', 'utf8');
  const secrets = [...wf.matchAll(/secrets\.([A-Z0-9_]+)/g)].map(m => m[1]);
  it('runs daily, and a hand run defaults to a dry run', () => {
    expect(wf).toMatch(/schedule:\s*\n\s*- cron:/);
    expect(wf).toMatch(/dry_run:[\s\S]*?default: true/);
    expect(wf).toContain("DRY_RUN: ${{ github.event_name == 'workflow_dispatch' && inputs.dry_run }}");
    expect(wf).toContain('health-check.ts --dry-run');
  });
  it('is read-only: reads the repo, writes nothing here (the issue goes through the issues token)', () => {
    expect(wf).toMatch(/permissions:\s*\n\s*contents: read\s*\n\s*\n/);
    expect(wf).not.toMatch(/: write/);
    expect(wf).not.toMatch(/R2_(RO_|LIVE_RO_)?SECRET_ACCESS_KEY/); // key ids only, never the secret halves
  });
  it('passes every credential the config checks live, under its own name', () => {
    for (const c of loadCredentials().filter(c => c.check !== 'none')) expect(secrets, c.name).toContain(c.name);
    expect(secrets).toContain('ATLAS_INTERNAL_ISSUES_TOKEN');
  });
});
