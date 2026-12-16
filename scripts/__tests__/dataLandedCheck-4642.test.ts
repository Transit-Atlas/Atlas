import { describe, expect, it } from 'vitest';
// @ts-expect-error: a plain .mjs CI script with no type declarations
import { DATA_WORKFLOWS, PAGES_BRANCH, pagesSuperseded, ON_DEMAND_BETA_URL, ON_DEMAND_CONFIG_DIR, ON_DEMAND_PREFIX, gateHold, jobLog, onDemandProblem, prProblem, releaseProblem, runProblem } from '../../.github/scripts/check-data-landed.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ON_DEMAND_PREFIX as SHARED_ON_DEMAND_PREFIX } from '../../shared/onDemandData';
import { DEFAULT_BETA_R2_PUBLIC_URL } from '../../shared/rules/paths';

// CIV-4642 (Ryan: "need to make sure this does not happen again"): the 12-07 refresh's data never went live and nothing
// flagged it. The daily check names a failed or skipped publish, a closed or stuck data pull request, and a stale release.
const now = Date.parse('2026-12-08T15:30:00Z');
const refresh = DATA_WORKFLOWS[0];
const run = { id: 47890821056, status: 'completed', conclusion: 'failure', created_at: '2026-12-07T09:00:00Z', html_url: 'https://x/run' };

describe('runProblem', () => {
  it('flags a write run whose publish step failed (the 12-07 refresh)', () => {
    expect(runProblem(refresh, run, [{ name: 'Publish verified data release', conclusion: 'failure' }, { name: 'Summarize the no-write run', conclusion: 'skipped' }])).toMatch(/publish step failed/);
  });
  it('flags a write run that failed before publishing', () => {
    expect(runProblem(refresh, run, [{ name: 'Publish verified data release', conclusion: 'skipped' }, { name: 'Summarize the no-write run', conclusion: 'skipped' }])).toMatch(/failed before its publish step/);
  });
  it('leaves a failed run alone once a release built after it started is live (published later from pending, or newer)', () => {
    const steps = [{ name: 'Publish verified data release', conclusion: 'failure' }, { name: 'Summarize the no-write run', conclusion: 'skipped' }];
    expect(runProblem(refresh, run, steps, '2026-12-07T21:10:00Z')).toBeNull();
    expect(runProblem(refresh, run, steps, '2026-12-04T20:40:53Z')).toMatch(/publish step failed/);
  });
  it('leaves a no-write run, a published run and a running one alone', () => {
    expect(runProblem(refresh, { ...run, conclusion: 'success' }, [{ name: 'Publish verified data release', conclusion: 'skipped' }, { name: 'Summarize the no-write run', conclusion: 'success' }])).toBeNull();
    expect(runProblem(refresh, { ...run, conclusion: 'success' }, [{ name: 'Publish verified data release', conclusion: 'success' }])).toBeNull();
    expect(runProblem(refresh, { ...run, status: 'in_progress' }, [{ name: 'Publish verified data release', conclusion: 'failure' }])).toBeNull();
  });
});

describe('prProblem', () => {
  const pr = { number: 2275, headRefName: 'automation/weekly-gtfs-refresh', url: 'https://x/pr', createdAt: '2026-12-07T12:00:00Z', mergedAt: null };
  it('flags a data pull request closed without merging (PR #2275)', () => {
    expect(prProblem({ ...pr, state: 'CLOSED', closedAt: '2026-12-07T19:47:00Z' }, now)).toMatch(/closed without merging/);
  });
  it('flags one stuck conflicting past the grace period, not one just opened', () => {
    expect(prProblem({ ...pr, state: 'OPEN', mergeable: 'CONFLICTING' }, now)).toMatch(/don't close it/);
    expect(prProblem({ ...pr, state: 'OPEN', mergeable: 'CONFLICTING', createdAt: '2026-12-08T14:30:00Z' }, now)).toBeNull();
  });
  it('leaves merged and mergeable ones alone', () => {
    expect(prProblem({ ...pr, state: 'MERGED', mergedAt: '2026-12-07T13:00:00Z' }, now)).toBeNull();
    expect(prProblem({ ...pr, state: 'OPEN', mergeable: 'MERGEABLE' }, now)).toBeNull();
  });
});

describe('releaseProblem', () => {
  it('flags a live release older than the weekly refresh allows, or an unreadable pointer', () => {
    expect(releaseProblem({ releaseId: 'release-old', generatedAt: '2026-11-29T00:00:00Z' }, now)).toMatch(/9 days old/);
    expect(releaseProblem(null, now)).toMatch(/could not be read/);
    expect(releaseProblem({ releaseId: 'release-new', generatedAt: '2026-12-04T20:40:53Z' }, now)).toBeNull();
  });
});

// CIV-4640: the daily deploy publishes the on-demand beta release; a failed publish there only prints an error, so this
// check goes red when the zone config changed after the live release was built and the next deploy has had its chance.
describe('onDemandProblem (CIV-4640)', () => {
  const manifest = { version: 'abc123', generatedAt: '2026-12-07T10:06:00Z' };
  it('keeps its copies equal to the shared values, and the config folder exists', () => {
    expect(ON_DEMAND_BETA_URL).toBe(DEFAULT_BETA_R2_PUBLIC_URL);
    expect(ON_DEMAND_PREFIX).toBe(SHARED_ON_DEMAND_PREFIX);
    expect(existsSync(join(import.meta.dirname, '../..', ON_DEMAND_CONFIG_DIR))).toBe(true);
  });
  it('flags config changed after the release was built, once the next deploy has passed', () => {
    expect(onDemandProblem(manifest, '2026-12-08T01:00:00Z', now)).toBeNull();
    expect(onDemandProblem(manifest, '2026-12-08T01:00:00Z', Date.parse('2026-12-09T15:00:00Z'))).toMatch(/hasn't put it live/);
  });
  it('is quiet when the release is newer than the change, and flags an unreadable release', () => {
    expect(onDemandProblem(manifest, '2026-12-01T09:00:00Z', now)).toBeNull();
    expect(onDemandProblem(null, '2026-12-01T09:00:00Z', now)).toMatch(/could not be read/);
  });
});

// CIV-5020: the 12-10 METS run (48447387171) was held by the release gate on evansville's red flags, and the alert said
// "the publish step failed". A hold names the held agencies and their red flags instead.
describe('a release gate hold (CIV-5020)', () => {
  const log = [
    '2026-12-10T02:53:06.744Z   held evansville: day-lost - no route lines on Sunday now (Sunday 6 -> 0)',
    '2026-12-10T02:53:06.744Z   held (allowed) evansville: drop - output would drop sharply against live data',
    '2026-12-10T02:53:06.744Z   held evansville: expired - service ended 20250115, before today (20261209)',
    '2026-12-10T02:53:06.745Z   held evansville: day-lost - no route lines on Sunday now (Sunday 6 -> 0)',
    '2026-12-10T02:53:06.750Z   Blocked: evansville',
    'Error: Refusing to publish data release release-mxgvwawr: the release diff gate blocked evansville.',
  ].join('\n');
  const steps = [{ name: 'Publish verified data release', conclusion: 'failure' }, { name: 'Summarize the no-write run', conclusion: 'skipped' }];

  it('reads the held agencies and their held flags once each, leaving out the allowed ones', () => {
    const hold = gateHold(log);
    expect(hold.blocked).toEqual(['evansville']);
    expect(hold.flags.get('evansville')).toEqual(['day-lost: no route lines on Sunday now (Sunday 6 -> 0)', 'expired: service ended 20250115, before today (20261209)']);
    expect(gateHold('Error: The live code was not ready')).toBeNull();
  });

  it('reports a hold as a hold, never as a failed publish', () => {
    const text = runProblem(refresh, run, steps, null, gateHold(log));
    expect(text).toMatch(/held by the release gate, not failed: evansville \(day-lost: .*; expired: .*\)/);
    expect(text).not.toMatch(/publish step failed/);
    // A failure the gate didn't cause still reads as one.
    expect(runProblem(refresh, run, steps, null, gateHold('Error: The live code was not ready'))).toMatch(/publish step failed/);
  });
  // CIV-5020 follow-up: the real log is coloured. `gh api` refused to print it, so every hold read as no hold.
  const coloured = log.split('\n').map(line => line
    .replace(/held (?!\()/, '\x1b[31mheld\x1b[0m ')
    .replace('Blocked: ', '\x1b[1;31mBlocked:\x1b[0m \x1b]8;;https://example.test\x07')
  ).join('\r\n') + '\x1b[?25h';

  it('still reads a hold from an older log that says RED', () => {
    const oldLog = log.replaceAll('held evansville', 'RED evansville').replace('held (allowed) evansville', 'RED (allowed) evansville');
    const hold = gateHold(oldLog);
    expect(hold?.blocked).toEqual(['evansville']);
    expect(hold?.flags.get('evansville')).toEqual(['day-lost: no route lines on Sunday now (Sunday 6 -> 0)', 'expired: service ended 20250115, before today (20261209)']);
  });

  it('reads a hold from a log full of terminal escape sequences', async () => {
    const fetchImpl = async (url: string, init: { headers: Record<string, string> }) => {
      expect(url).toBe('https://api.github.com/repos/Transit-Atlas/Atlas/actions/jobs/42/logs');
      expect(init.headers.Authorization).toBe('Bearer t0k');
      return new Response(coloured);
    };
    const text = await jobLog('Transit-Atlas/Atlas', 42, { token: 't0k', fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(text).toContain('\x1b[');
    const hold = gateHold(text);
    expect(hold?.blocked).toEqual(['evansville']);
    expect(hold?.flags.get('evansville')).toEqual(['day-lost: no route lines on Sunday now (Sunday 6 -> 0)', 'expired: service ended 20250115, before today (20261209)']);
  });

  it('reads an unreadable log as no hold', async () => {
    const fetchImpl = async () => new Response('gone', { status: 410 });
    expect(await jobLog('Transit-Atlas/Atlas', 42, { token: 't0k', fetchImpl: fetchImpl as unknown as typeof fetch })).toBe('');
  });
});

// CIV-5557: #2375 (pages for release-mxm8pu00) was closed when #2378 (release-mxmlccrp) replaced it and merged; the check
// flagged #2375 as not live. A pages pull request is skipped when main's pages are newer; config pull requests stay strict.
describe('superseded agency pages pull requests (CIV-5557)', () => {
  const at = Date.parse('2026-12-14T10:00:00Z');
  const pr2375 = { number: 2375, state: 'CLOSED', mergedAt: null, closedAt: '2026-12-13T22:16:24Z', createdAt: '2026-12-13T19:40:00Z', headRefName: PAGES_BRANCH, url: 'https://x/2375' };
  const prPages = { releaseId: 'release-mxm8pu00', generatedAt: '2026-12-13T19:37:59.022Z' };
  const mainPages = { releaseId: 'release-mxmlccrp', generatedAt: '2026-12-14T01:30:12.511Z' };
  it('skips #2375 once #2378\'s newer pages are on main', () => {
    expect(pagesSuperseded(prPages, mainPages)).toBe(true);
    expect(prProblem(pr2375, at, { pr: prPages, main: mainPages })).toBeNull();
  });
  it('still flags it when main\'s pages are older or either header is unreadable', () => {
    expect(prProblem(pr2375, at, { pr: mainPages, main: prPages })).toMatch(/closed without merging/);
    expect(prProblem(pr2375, at, { pr: null, main: mainPages })).toMatch(/closed without merging/);
    expect(prProblem(pr2375, at)).toMatch(/closed without merging/);
  });
  it('keeps the strict rule for a config refresh pull request, whatever the pages say', () => {
    expect(prProblem({ ...pr2375, headRefName: 'automation/weekly-gtfs-refresh' }, at, { pr: prPages, main: mainPages })).toMatch(/closed without merging/);
  });
});

// A publish-pending run waiting in atlas-data-release is cancelled unstarted when another data-release run replaces
// it, and the check never looked at publish-pending runs, so the pending release waited an extra day unnamed.
describe('a pending release replaced while waiting', () => {
  // No timed retry: a person may have cancelled the run to hold the release, and a retry would also skip the condition that the deploy succeeded.
  it('is only reported, never retried on a timer', () => {
    const wf = readFileSync('.github/workflows/publish-pending-release.yml', 'utf8');
    expect(wf).not.toMatch(/^ {2}schedule:/m);
    expect(wf).toContain("github.event_name == 'workflow_dispatch' || (github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.display_title != 'Site: deploy between mornings')");
  });
  const pending = DATA_WORKFLOWS.find(w => w.file === 'publish-pending-release.yml');
  const cancelled = { id: 48280000001, status: 'completed', conclusion: 'cancelled', created_at: '2026-12-08T11:05:00Z', html_url: 'https://x/run' };
  it('is one of the data workflows, with the pending publish step name', () => {
    expect(pending).toMatchObject({ publish: 'Publish the pending release', pending: true });
  });
  it('flags a cancelled pending run while a pending release is still waiting, naming the shared queue', () => {
    expect(runProblem(pending, cancelled, [], null, null, true)).toMatch(/cancelled before it published/);
    expect(runProblem(pending, cancelled, [], null, null, true)).toMatch(/atlas-data-release/);
  });
  it('leaves a cancelled pending run alone once nothing is waiting (a later run published or dropped it)', () => {
    expect(runProblem(pending, cancelled, [], null, null, false)).toBeNull();
  });
  it('flags a pending publish failure only while a pending release is still waiting', () => {
    const steps = [{ name: 'Publish the pending release', conclusion: 'failure' }];
    expect(runProblem(pending, { ...cancelled, conclusion: 'failure' }, steps, null, null, true)).toMatch(/publish step failed/);
    expect(runProblem(pending, { ...cancelled, conclusion: 'failure' }, steps, null, null, false)).toBeNull();
  });
  it('leaves a no-pending-release run and a cancelled refresh alone', () => {
    expect(runProblem(pending, { ...cancelled, conclusion: 'success' }, [{ name: 'Publish the pending release', conclusion: 'skipped' }], null, null, true)).toBeNull();
    expect(runProblem(refresh, cancelled, [])).toBeNull();
  });
});
