/** CIV-7793: somebody hears on the first day that a rebuild is holding the daily refreshes. */
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { rebuildWaitsReason } from '../../pipeline/releaseDayLimit';
import { ALARM_MARKER } from '../ops/oneIssue';
import { waitAction, waitBody, waitedBefore } from '../ops/tell-rebuild-wait';

const wait = rebuildWaitsReason({ releaseId: 'release-my72hjbd', runId: '77' });

describe('the issue about a waiting rebuild', () => {
  it('opens on the first day, naming the rebuild and both ways out, and says nothing twice', () => {
    expect(waitAction(true, wait, null)).toBe('open');
    const body = waitBody(wait, 'https://run');
    expect(body).toContain('release-my72hjbd');
    expect(body).toContain('Run publish-built-release.yml with release_id=release-my72hjbd, upload_run_id=77');
    expect(body).toContain('To give it up instead, start a refresh of a few agencies by hand');
    expect(body).toMatch(ALARM_MARKER);
    expect(waitAction(true, wait, waitedBefore(body))).toBe('none');
  });

  it('is updated for another rebuild, one known only by its run included, and closes when none waits', () => {
    const before = waitedBefore(waitBody(wait, 'u')), other = rebuildWaitsReason({ releaseId: null, runId: '88' });
    expect(waitAction(true, other, before)).toBe('update');
    expect(waitedBefore(waitBody(other, 'u'))).toEqual(['88']);
    expect(waitAction(true, '', before)).toBe('close');
    expect(waitAction(true, '', null)).toBe('none');
  });

  it('stays as it is on a day that did not look', () => {
    expect(waitAction(false, '', ['release-my72hjbd'])).toBe('none');
  });
});

it('the daily feed check looks for a waiting rebuild every day and hands it on', () => {
  type Step = { name?: string; id?: string; if?: string; run?: string; env?: Record<string, string>; 'continue-on-error'?: boolean };
  const steps = (load(readFileSync('.github/workflows/daily-feed-check.yml', 'utf8')) as { jobs: { check: { steps: Step[] } } }).jobs.check.steps;
  const look = steps.findIndex(s => s.id === 'limit'), tell = steps.findIndex(s => s.run === 'npx tsx scripts/ops/tell-rebuild-wait.ts');
  expect(steps[look].if).toBeUndefined();
  expect(steps[look].run).toContain('--report --unfinished-rebuild');
  // After the refresh, so an issue that can't be filed never stops it.
  expect(tell).toBeGreaterThan(steps.findIndex(s => s.name === 'Refresh only the newer agencies'));
  expect(steps[tell]['continue-on-error']).toBeUndefined();
  expect(steps[tell].if).toBe("${{ !cancelled() && steps.limit.outcome == 'success' && !(github.event_name == 'workflow_dispatch' && inputs.dry_run) }}");
  expect(steps[tell].env).toMatchObject({
    REBUILD_WAIT: '${{ steps.limit.outputs.rebuild_wait }}', REBUILD_CHECKED: '${{ steps.limit.outputs.rebuild_checked }}', ISSUES_TOKEN: '${{ secrets.ATLAS_INTERNAL_ISSUES_TOKEN }}',
  });
  const script = readFileSync('scripts/ops/release-day-limit.ts', 'utf8');
  expect(script).toContain('`held=${reason != null}\\nrebuild_checked=${rebuildWait != null}\\nrebuild_wait=${rebuildWait ?? \'\'}\\n`');
});
