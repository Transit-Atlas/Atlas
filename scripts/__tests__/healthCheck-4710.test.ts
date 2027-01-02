import { FULL_REFRESH_TITLE, WEEK_LEAD_MS, isFullRefresh } from '../../.github/scripts/start-weekly-refresh.mjs';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  credentialProblem, dailyDueAt, daysLeft, errorLine, errorProblems, errorSpike, EXPIRY_WARN_DAYS, isoDay, loadCredentials, markerProblems,
  liveNotListed, missedLine, missedStartProblem, problemMarker, RECORD_GRACE_MS, recordLine, REFRESH_START_GRACE_MS,
  releasesWithoutRecord, reportBody, siteErrors, SPIKE_MIN_ERRORS, START_GRACE_MS, weeklyDueAt, type CredentialResult,
} from '../ops/health-check';
import { oneIssueAction } from '../ops/oneIssue';
import { TIMED_JOBS } from '../../workers/daily-deploy-cron/src/timedJobs';
import { DAILY_DEPLOY_UTC } from '../../workers/daily-deploy-cron/src/index';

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
  // CIV-8274: both sites are on Cloudflare; the check read Vercel's count, and passed while it couldn't.
  const at = (hoursAgo: number, host: string, status: number, requests: number) => ({ host, hour: new Date(NOW - hoursAgo * 3_600_000).toISOString(), status, requests });
  const WWW = 'www.transitatlas.fyi', BARE = 'transitatlas.fyi', BETA = 'beta.transitatlas.fyi';
  it('counts 500 and over, for www with the bare address, and for beta apart', () => {
    const got = siteErrors([at(1, WWW, 200, 9000), at(1, WWW, 404, 300), at(2, WWW, 500, 15), at(3, BARE, 503, 10), at(30, WWW, 502, 7), at(1, BETA, 200, 50), at(1, 'data.transitatlas.fyi', 500, 99)], NOW);
    expect(got).toEqual([{ site: 'www', last24h: 25, priorDailyAverage: 1, spike: true }, { site: 'beta', last24h: 0, priorDailyAverage: 0, spike: false }]);
    expect(errorProblems(got)).toEqual(['Server errors on www spiked: 25 in the last 24 hours, against 1.0 a day the week before']);
    expect(errorLine(got)).toContain('www 25 against 1.0 (spike); beta 0 against 0.0.');
  });
  it('a count that is missing or refused is a problem, never a pass', () => {
    expect(() => siteErrors([at(1, WWW, 200, 9)], NOW)).toThrow('no requests for beta');
    expect(() => siteErrors([at(40, WWW, 200, 9), at(1, BETA, 200, 9)], NOW)).toThrow('no requests for www');
    expect(errorProblems('HTTP 403')).toEqual(["Not checked: the site's server errors couldn't be read (HTTP 403)"]);
    const source = readFileSync('scripts/ops/health-check.ts', 'utf8');
    expect(source).toContain("if (typeof errors === 'string') process.exitCode = 1;");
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

  // CIV-6487: an expired token breaks a job silently, so every token or key a workflow reads is tracked here, and every
  // GitHub secret the check reads live is handed to it.
  it('tracks every token and key the workflows read, and the health check is given each one it checks live', () => {
    const tracked = new Set(loadCredentials().map(c => c.name));
    const dir = '.github/workflows';
    const read = new Set(readdirSync(dir).flatMap(f => [...readFileSync(`${dir}/${f}`, 'utf8').matchAll(/secrets\.([A-Z0-9_]+)/g)].map(m => m[1])));
    const tokenLike = [...read]
      // GITHUB_TOKEN is the run's own token from Actions: it never expires.
      .filter(n => n !== 'GITHUB_TOKEN' && /(TOKEN|API_KEY|ANTHROPIC_KEY|ACCESS_KEY_ID)$|^LINEAR_API_KEY/.test(n)).sort();
    expect(tokenLike.filter(n => !tracked.has(n))).toEqual([]);
    const healthEnv = readFileSync(`${dir}/health-check.yml`, 'utf8');
    const liveInGithub = loadCredentials().filter(c => c.check !== 'none' && c.where.startsWith('GitHub secret') && read.has(c.name));
    expect(liveInGithub.filter(c => !healthEnv.includes(`${c.name}: \${{ secrets.${c.name} }}`)).map(c => c.name)).toEqual([]);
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
  it('flags a live release the public list does not name (CIV-7815)', () => {
    expect(liveNotListed('r5', history)).toContain("doesn't name the live release r5");
    expect(liveNotListed('r4', history)).toBeNull();
    expect(liveNotListed('r4', { releases: [] })).toContain('unless the file is damaged');
    expect(liveNotListed(undefined, history)).toBeNull();
  });
  it('says so in the report, and flags the records token when it is not set', () => {
    expect(recordLine(['r4'])).toBe('Release change records: none for r4.');
    expect(recordLine([])).toContain('every kept release has one');
    expect(credentialProblem(cred({ works: false, note: 'not set' }), NOW)).toBe('X_TOKEN is not set, so its job only warns and skips');
    expect(loadCredentials().find(c => c.name === 'ATLAS_INTERNAL_RECORDS_TOKEN')).toMatchObject({ check: 'github-pat', required: true });
  });
});

describe('scheduled starts that never happened', () => {
  const byDispatch = (r: { event: string }) => r.event === 'workflow_dispatch';
  // Monday 2026-12-14 06:00 UTC is the refresh slot; Tuesday 11:20 UTC is when this daily check runs.
  const mondayDue = Date.UTC(2026, 11, 14, 6, 0);
  const deployDue = Date.UTC(2026, 11, 15, 10, 5);
  const tueCheck = Date.UTC(2026, 11, 15, 11, 20);
  it('reads the slots from the shared sources, not copies', () => {
    const cron = (JSON.parse(readFileSync('public/data/feed-refresh.json', 'utf8')) as { scheduleCron: string }).scheduleCron;
    expect(weeklyDueAt(cron, Date.UTC(2026, 11, 16, 11, 20))).toBe(mondayDue);
    expect(weeklyDueAt(cron, Date.UTC(2026, 11, 13, 12, 0))).toBe(Date.UTC(2026, 11, 7, 6, 0)); // Sunday: last Monday's slot
    expect(weeklyDueAt('not a cron', tueCheck)).toBeNull();
    expect(dailyDueAt(DAILY_DEPLOY_UTC.hour, DAILY_DEPLOY_UTC.minute, tueCheck)).toBe(deployDue);
    expect(dailyDueAt(DAILY_DEPLOY_UTC.hour, DAILY_DEPLOY_UTC.minute, Date.UTC(2026, 11, 15, 9, 0))).toBe(Date.UTC(2026, 11, 14, 10, 5));
  });
  it('flags the daily deploy when its run never started, once the grace passes', () => {
    const yesterdayOnly = [{ createdAt: '2026-12-14T10:05:31Z', event: 'workflow_dispatch' }];
    expect(missedStartProblem('The daily deploy', deployDue, START_GRACE_MS, yesterdayOnly, byDispatch, tueCheck)).toMatch(/never started for its 2026-12-15 10:05 UTC slot/);
    expect(missedStartProblem('The daily deploy', deployDue, START_GRACE_MS, [{ createdAt: '2026-12-15T10:05:04Z', event: 'workflow_dispatch' }], byDispatch, tueCheck)).toBeNull();
    expect(missedStartProblem('The daily deploy', deployDue, START_GRACE_MS, [], byDispatch, Date.UTC(2026, 11, 15, 10, 20))).toBeNull(); // still in grace
  });
  it('flags the Monday refresh on Tuesday, allows GitHub its late Monday, and ignores scoped dispatches', () => {
    const scoped = [{ createdAt: '2026-12-15T14:00:00Z', event: 'workflow_dispatch', title: 'Feeds: some agencies' }, { createdAt: '2026-12-15T09:00:00Z', event: 'workflow_dispatch', title: 'Feeds: no-write check' }];
    expect(missedStartProblem('The Monday feed refresh', mondayDue, REFRESH_START_GRACE_MS, scoped, isFullRefresh, tueCheck)).toMatch(/never started for its 2026-12-14 06:00 UTC slot/);
    expect(missedStartProblem('The Monday feed refresh', mondayDue, REFRESH_START_GRACE_MS, [{ createdAt: '2026-12-15T02:00:00Z', event: 'schedule' }], isFullRefresh, tueCheck)).toBeNull();
    // CIV-6237: Cloudflare's start and GitHub's backup both go through refresh-monday.yml, which dispatches the full refresh.
    expect(missedStartProblem('The Monday feed refresh', mondayDue, REFRESH_START_GRACE_MS, [{ createdAt: '2026-12-14T06:05:40Z', event: 'workflow_dispatch', title: FULL_REFRESH_TITLE }], isFullRefresh, tueCheck)).toBeNull();
    expect(missedStartProblem('The Monday feed refresh', mondayDue, REFRESH_START_GRACE_MS, [], isFullRefresh, Date.UTC(2026, 11, 14, 11, 20))).toBeNull(); // Monday noon: grace
  });
  it('a full refresh started by hand on Sunday evening is that week\'s, so the starter skips Monday and nothing is missed', () => {
    const sunday = [{ createdAt: '2026-12-14T01:30:00Z', event: 'workflow_dispatch', title: FULL_REFRESH_TITLE }];
    expect(missedStartProblem('The Monday feed refresh', mondayDue, REFRESH_START_GRACE_MS, sunday, isFullRefresh, tueCheck, false, WEEK_LEAD_MS)).toBeNull();
    const lastWeek = [{ createdAt: '2026-12-13T20:00:00Z', event: 'workflow_dispatch', title: FULL_REFRESH_TITLE }];
    expect(missedStartProblem('The Monday feed refresh', mondayDue, REFRESH_START_GRACE_MS, lastWeek, isFullRefresh, tueCheck, false, WEEK_LEAD_MS)).toMatch(/never started/);
  });
  it('a deploy started by hand hours later does not hide a cron that never fired', () => {
    const byHand = [{ createdAt: '2026-12-15T21:30:39Z', event: 'workflow_dispatch' }];
    const later = Date.UTC(2026, 11, 16, 5, 0);
    expect(missedStartProblem('The daily deploy', deployDue, START_GRACE_MS, byHand, byDispatch, later, true)).toMatch(/never started/);
    expect(missedStartProblem('The daily deploy', deployDue, START_GRACE_MS, [{ createdAt: '2026-12-15T10:05:59Z', event: 'workflow_dispatch' }], byDispatch, later, true)).toBeNull();
  });
  it('reads every page of runs, counts only the full refresh, and keeps the last miss while a new slot is in its grace', () => {
    const src = readFileSync('scripts/ops/health-check.ts', 'utf8');
    expect(src).toContain('&per_page=100&page=${page}');
    expect(src).toContain('refreshRuns, isFullRefresh, now, false, WEEK_LEAD_MS)');
    const cron = (JSON.parse(readFileSync('public/data/feed-refresh.json', 'utf8')) as { scheduleCron: string }).scheduleCron;
    expect(weeklyDueAt(cron, Date.UTC(2026, 11, 14, 11, 20) - REFRESH_START_GRACE_MS)).toBe(Date.UTC(2026, 11, 7, 6, 0));
    expect(dailyDueAt(DAILY_DEPLOY_UTC.hour, DAILY_DEPLOY_UTC.minute, Date.UTC(2026, 11, 15, 10, 30) - START_GRACE_MS)).toBe(Date.UTC(2026, 11, 14, 10, 5));
  });
  it('says what happened in the report, including a check that could not be read', () => {
    expect(missedLine({ problems: [], unchecked: [] })).toBe('Scheduled starts: the daily deploy and the Monday refresh both started.');
    expect(missedLine({ problems: [], unchecked: ['The Monday refresh could not be checked (GitHub answered HTTP 403).'] })).toContain('could not be checked');
    expect(reportBody([], 'not checked', [], NOW, undefined, 'not checked', { problems: ['The daily deploy never started.'], unchecked: [] })).toContain('Scheduled starts: The daily deploy never started.');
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
    expect(TIMED_JOBS.find(j => j.workflow === 'health-check.yml')).toMatchObject({ hours: [11], inputs: { dry_run: 'false' } }); // CIV-6370: started by the Cloudflare cron
    expect(wf).toMatch(/dry_run:[\s\S]*?default: true/);
    expect(wf).toContain("DRY_RUN: ${{ github.event_name == 'workflow_dispatch' && inputs.dry_run }}");
    expect(wf).toContain('health-check.ts --dry-run');
  });
  it('is read-only: reads the repo and the run lists, writes nothing here (the issue goes through the issues token)', () => {
    expect(wf).toMatch(/permissions:\s*\n\s*contents: read\s*\n\s*actions: read\s*\n/);
    expect(wf).not.toMatch(/: write/);
    // CIV-7839: one step reads storage, with the pair that can only read. The check itself gets key ids only, never the secret halves.
    expect(wf.match(/secrets\.R2_\w*SECRET_ACCESS_KEY/g)).toEqual(['secrets.R2_RO_SECRET_ACCESS_KEY']);
    expect(wf.slice(wf.indexOf('- name: Check errors and tokens'))).not.toMatch(/SECRET_ACCESS_KEY/);
  });
  it('only alarms when a scheduled start is missed: it reads run lists and dispatches nothing', () => {
    expect(wf).toContain('GITHUB_TOKEN: ${{ github.token }}');
    expect(readFileSync('scripts/ops/health-check.ts', 'utf8')).not.toMatch(/dispatches|workflow run /);
  });
  it('passes every credential the config checks live, under its own name', () => {
    for (const c of loadCredentials().filter(c => c.check !== 'none')) expect(secrets, c.name).toContain(c.name);
    expect(secrets).toContain('ATLAS_INTERNAL_ISSUES_TOKEN');
  });
});
