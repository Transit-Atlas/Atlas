import { execFile } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { load } from 'js-yaml';
import { describe, expect, it, vi } from 'vitest';
import { runProblem, DATA_WORKFLOWS } from '../../.github/scripts/check-data-landed.mjs';
import { FULL_REFRESH_TITLE, decide, isFullRefresh, weeklySlot } from '../../.github/scripts/start-weekly-refresh.mjs';
import { dispatchRefreshMonday, workflowsFor } from '../../workers/daily-deploy-cron/src/index';

/**
 * CIV-6237: GitHub started the Monday refresh 12 to 18 hours late. Cloudflare and GitHub's own timer now both call
 * refresh-monday.yml, which starts the refresh once a week at most.
 */
const ROOT = new URL('../..', import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
type Workflow = { on: Record<string, { cron: string }[] | { inputs?: Record<string, { default?: unknown }> } | null>; 'run-name'?: string; concurrency?: { group: string; 'cancel-in-progress': boolean }; jobs: Record<string, { if?: string; needs?: string[]; permissions?: object; steps: { run?: string; env?: Record<string, string> }[] }> };
const yml = (f: string) => load(read(`.github/workflows/${f}`)) as Workflow;
const CRON = (JSON.parse(read('public/data/feed-refresh.json')) as { scheduleCron: string }).scheduleCron;
const MONDAY = Date.UTC(2026, 11, 21, 6, 0);
const at = (iso: string) => Date.parse(iso);
const run = (over: object = {}) => ({ id: 1, title: FULL_REFRESH_TITLE, event: 'workflow_dispatch', createdAt: '2026-12-21T06:05:40Z', status: 'in_progress', conclusion: null, url: 'https://x/1', ...over });

describe('whether to start this week\'s refresh', () => {
  it('starts it on Monday, on time or as late as GitHub has been, when none ran', () => {
    expect(weeklySlot(CRON, at('2026-12-21T06:05:10Z'))).toBe(MONDAY);
    for (const now of ['2026-12-21T06:00:05Z', '2026-12-21T06:05:10Z', '2026-12-22T00:32:00Z']) expect(decide([], weeklySlot(CRON, at(now)), at(now)).start, now).toBe(true);
  });
  it('starts nothing on any other night', () => {
    for (const day of [20, 22, 23, 24, 25, 26, 27]) {
      const now = Date.UTC(2026, 11, day, 6, 5);
      expect(decide([], weeklySlot(CRON, now), now).start, `December ${day}`).toBe(false);
    }
  });
  it.each(['in_progress', 'queued', 'pending', 'completed'])('does nothing when this week\'s full refresh is %s, whoever started it', status => {
    expect(decide([run({ status, conclusion: status === 'completed' ? 'success' : null })], MONDAY, MONDAY + 13 * 3_600_000).start).toBe(false);
  });
  it('a failed one counts: starting a second is a person\'s decision', () => {
    expect(decide([run({ status: 'completed', conclusion: 'failure' })], MONDAY, MONDAY + 3_600_000)).toMatchObject({ start: false, why: expect.stringContaining('already ran (failure)') });
  });
  it('a refresh of named agencies, a no-write check and last week\'s refresh don\'t count', () => {
    const others = [run({ title: 'Feeds: some agencies' }), run({ title: 'Feeds: no-write check' }), run({ createdAt: '2026-12-14T06:05:40Z' })];
    expect(decide(others, MONDAY, MONDAY + 300_000).start).toBe(true);
  });
  it('one cancelled before it began never ran', () => {
    expect(decide([run({ status: 'completed', conclusion: 'cancelled', neverStarted: true })], MONDAY, MONDAY + 3_600_000).start).toBe(true);
  });
  it('counts GitHub\'s own starts from before this change', () => {
    expect(isFullRefresh({ title: 'Feeds: download new feeds', event: 'schedule' })).toBe(true);
  });
});

describe('both timers in the same minute', () => {
  /** Runs the real script against a stand-in gh that keeps its runs in a file, with the clock at the Monday slot. */
  const calls = async (n: number, waiting = 0) => {
    const dir = mkdtempSync(join(tmpdir(), 'monday-'));
    try {
      mkdirSync(join(dir, 'public/data'), { recursive: true });
      writeFileSync(join(dir, 'public/data/feed-refresh.json'), JSON.stringify({ scheduleCron: CRON }));
      writeFileSync(join(dir, 'runs.json'), '[]');
      writeFileSync(join(dir, 'waiting'), String(waiting));
      writeFileSync(join(dir, 'starts'), '');
      writeFileSync(join(dir, 'gh'), `#!${process.execPath}
const fs = require('fs'); const a = process.argv.slice(2).join(' '); const f = n => ${JSON.stringify(dir)} + '/' + n;
if (a.includes('concurrency_groups')) { const w = +fs.readFileSync(f('waiting'), 'utf8'); fs.writeFileSync(f('waiting'), String(Math.max(0, w - 1))); if (!w) { console.error('gh: Not Found (HTTP 404)'); process.exit(1); } console.log(JSON.stringify({ group_members: [{ status: 'in_progress' }, { status: 'pending' }] })); }
else if (a.startsWith('workflow run')) { fs.appendFileSync(f('starts'), a + '\\n'); fs.writeFileSync(f('runs.json'), JSON.stringify([{ id: 7, display_title: '${FULL_REFRESH_TITLE}', event: 'workflow_dispatch', created_at: '2026-12-21T06:05:20Z', status: 'queued', conclusion: null, html_url: 'https://x/7' }])); }
else if (a.includes('/runs?')) console.log(JSON.stringify([{ workflow_runs: JSON.parse(fs.readFileSync(f('runs.json'), 'utf8')) }]));
else process.exit(9);
`);
      chmodSync(join(dir, 'gh'), 0o755);
      writeFileSync(join(dir, 'clock.cjs'), `const t = ${MONDAY + 310_000}; Date.now = () => t;`);
      const once = () => promisify(execFile)(process.execPath, ['-r', join(dir, 'clock.cjs'), join(ROOT, '.github/scripts/start-weekly-refresh.mjs')], { cwd: dir, env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, WEEKLY_START_SLEEP_MS: '1' } });
      const out: string[] = [];
      for (let i = 0; i < n; i++) out.push((await once()).stdout);
      return { out, starts: readFileSync(join(dir, 'starts'), 'utf8').trim().split('\n').filter(Boolean) };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };

  it('GitHub runs the two calls one after the other, so the second finds the first one\'s refresh and starts nothing', async () => {
    expect(yml('refresh-monday.yml').concurrency).toEqual({ group: 'refresh-monday', 'cancel-in-progress': false });
    const { out, starts } = await calls(2);
    expect(starts).toEqual(['workflow run refresh-feeds.yml --repo Transit-Atlas/Atlas --ref main -f mode=write']);
    expect(out[0]).toContain('Started.');
    expect(out[1]).toContain("This week's refresh is under way (queued)");
  });
  it('waits for a run already waiting in the data release queue, rather than cancelling it', async () => {
    const { out, starts } = await calls(1, 2);
    expect(out[0]).toContain('Waiting for it to begin first');
    expect(starts).toHaveLength(1);
  });
});

describe('the workflows and the timer', () => {
  it('only refresh-monday.yml has the Monday timer, and the two titles agree', () => {
    expect(yml('refresh-feeds.yml').on.schedule).toBeUndefined();
    expect(yml('refresh-monday.yml').on.schedule).toEqual([{ cron: CRON }]);
    expect(yml('refresh-feeds.yml')['run-name']).toBe(`Feeds: \${{ inputs.mode != 'write' && 'no-write check' || inputs.agencies == '' && '${FULL_REFRESH_TITLE.replace('Feeds: ', '')}' || 'some agencies' }}`);
  });
  it('Cloudflare calls it for real at 06:05 UTC every night; a hand run is a dry run', async () => {
    expect(workflowsFor(Date.UTC(2026, 11, 21, 6, 5))).toEqual(['uptime-check.yml', 'refresh-monday.yml']);
    expect(workflowsFor(Date.UTC(2026, 11, 20, 6, 5))).toContain('refresh-monday.yml');
    expect(workflowsFor(Date.UTC(2026, 11, 21, 6, 20))).toEqual(['uptime-check.yml']);
    const ok = vi.fn(async () => new Response(null, { status: 204 }));
    await dispatchRefreshMonday({ GITHUB_DISPATCH_TOKEN: 't' }, ok as unknown as typeof fetch);
    const [url, init] = ok.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/workflows\/refresh-monday\.yml\/dispatches$/);
    expect(JSON.parse(init.body as string)).toEqual({ ref: 'main', inputs: { dry_run: 'false' } });
    expect((yml('refresh-monday.yml').on.workflow_dispatch as { inputs: Record<string, { default?: unknown }> }).inputs.dry_run.default).toBe(true);
  });
});

describe('a refresh that fails is reported the same morning', () => {
  const refresh = DATA_WORKFLOWS[0];
  const ended = (over: object) => ({ id: 9, status: 'completed', created_at: '2026-12-21T06:05:40Z', html_url: 'https://x/9', display_title: FULL_REFRESH_TITLE, ...over });
  it('a refresh GitHub\'s own token started asks for the check itself, whatever happened to it', () => {
    const job = yml('refresh-feeds.yml').jobs['check-live'];
    expect(job.needs).toEqual(['safety-stop', 'refresh']);
    expect(job.if).toBe("${{ always() && inputs.mode == 'write' && github.actor == 'github-actions[bot]' }}");
    expect(job.permissions).toEqual({ actions: 'write' });
    expect(job.steps[0].run).toContain('data-landed-check.yml');
    expect(job.steps[0].run).toContain('-f wait_for_run="$GITHUB_RUN_ID"');
  });
  it('names one that hit its time limit, failed before its first real step, or failed to publish', () => {
    const publish = (conclusion: string) => [{ name: refresh.publish, conclusion }];
    expect(runProblem(refresh, ended({ conclusion: 'cancelled' }), publish('skipped'))).toMatch(/full refresh ended \(cancelled\) before it published/);
    expect(runProblem(refresh, ended({ conclusion: 'cancelled' }), publish('cancelled'))).toMatch(/before it published/);
    expect(runProblem(refresh, ended({ conclusion: 'failure' }), [])).toMatch(/ended \(failure\)/);
    expect(runProblem(refresh, ended({ conclusion: 'failure' }), publish('skipped'))).toMatch(/failed before its publish step/);
    expect(runProblem(refresh, ended({ conclusion: 'failure' }), publish('failure'))).toMatch(/publish step failed/);
  });
  it('says nothing about one that published, or a no-write check that failed', () => {
    expect(runProblem(refresh, ended({ conclusion: 'success' }), [{ name: refresh.publish, conclusion: 'success' }])).toBeNull();
    expect(runProblem(refresh, ended({ conclusion: 'failure', display_title: 'Feeds: no-write check' }), [])).toBeNull();
  });
});
