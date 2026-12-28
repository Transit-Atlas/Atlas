import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it, vi } from 'vitest';
import { BETWEEN_TITLE, CHECKS_NAME, CHECK_ONLY_TITLE, GAP_HOURS, MORNING_UTC, contentBlock, passedChecks, shippingFiles, timingBlock } from '../../.github/scripts/between-deploys.mjs';
import { DAILY_DEPLOY_UTC, dispatchDeployBetween, workflowsFor } from '../../workers/daily-deploy-cron/src/index';

/** CIV-5857 (Ryan picked 1): "At most every 6 hours, and only when something new has passed its checks." */
const ROOT = new URL('../..', import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
interface Step { name?: string; if?: string; run?: string; uses?: string }
interface Job { if?: string; needs?: string; name?: string; concurrency?: { group: string }; steps: Step[] }
const yml = (f: string) => load(read(`.github/workflows/${f}`)) as { 'run-name'?: string; on: { workflow_dispatch: { inputs: Record<string, { default?: unknown }> } }; jobs: Record<string, Job> };
const at = (iso: string) => Date.parse(iso);
const deploy = (startedAt: string, over: object = {}) => ({ id: 1, title: 'Site: daily deploy', status: 'completed', conclusion: 'success', startedAt, sha: 'a', url: 'https://x/1', ...over });
const MORNING = deploy('2026-12-16T10:05:59Z');

describe('when a deploy between mornings may start', () => {
  /** Plays a day from one morning deploy to the next, with something new at every hour, and returns the deploy times. */
  const day = (handDeploys: string[] = []) => {
    const runs = [MORNING, ...handDeploys.map(t => deploy(t))];
    for (let h = 0; h < 24; h++) {
      const now = Date.UTC(2026, 11, 16, 10 + h, 5, 40);
      if (!workflowsFor(Date.UTC(2026, 11, 16, 10 + h, 5)).includes('deploy-between-mornings.yml')) continue;
      const past = runs.filter(r => at(r.startedAt) <= now).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
      if (timingBlock(past, now) === null) runs.push(deploy(new Date(now + 60_000).toISOString(), { title: BETWEEN_TITLE }));
    }
    return runs.map(r => r.startedAt.slice(5, 16)).sort();
  };
  it('a busy day has 4 deploys, 6 hours apart, the morning one included', () => {
    expect(day()).toEqual(['12-16T10:05', '12-16T16:06', '12-16T22:06', '12-17T04:06']);
  });
  it('a deploy started by hand counts', () => {
    expect(day(['2026-12-16T15:00:00Z'])).toEqual(['12-16T10:05', '12-16T15:00', '12-16T21:06', '12-17T03:06']);
  });
  it('waits its turn behind a deploy under way, and ignores a recorder check', () => {
    const now = at('2026-12-16T17:05:30Z');
    expect(timingBlock([deploy('2026-12-16T10:05:59Z', { status: 'in_progress', conclusion: null })], now)).toContain('under way');
    expect(timingBlock([deploy('2026-12-16T16:50:00Z', { title: CHECK_ONLY_TITLE }), MORNING], now)).toBeNull();
  });
  it('never crowds the next morning\'s deploy', () => {
    expect(timingBlock([], at('2026-12-17T04:05:30Z'))).toBeNull();
    for (const t of ['2026-12-17T04:30:00Z', '2026-12-17T09:50:00Z', '2026-12-16T10:30:00Z']) expect(timingBlock([], at(t)), t).toContain('morning deploy');
  });
});

describe('what stops one', () => {
  const ready = { changed: ['src/App.tsx'], passed: true, queue: [], pendingRelease: false };
  it('goes ahead with something new that passed', () => expect(contentBlock(ready)).toBeNull());
  it('nothing new, or only tests, notes and workflows', () => {
    expect(contentBlock({ ...ready, changed: [] })).toContain('Nothing that ships');
    expect(contentBlock({ ...ready, changed: ['CHANGELOG.md', 'src/__tests__/a.test.ts', '.github/workflows/ci.yml', 'scripts/ops/x.ts'] })).toContain('Nothing that ships');
    expect(shippingFiles(['docs/legal/terms.md', 'mcp/server.ts', 'workers/atlas-mcp/src/index.ts', 'config/agencies/ttc.json'])).toHaveLength(4);
  });
  it('a list too long to read counts as new', () => expect(contentBlock({ ...ready, changed: null })).toBeNull());
  it('checks that failed or haven\'t finished', () => expect(contentBlock({ ...ready, passed: false })).toContain("hasn't passed"));
  it.each(['in_progress', 'pending'])('a data job that is %s', status => {
    expect(contentBlock({ ...ready, queue: [{ name: 'Feeds: full refresh', status }] })).toContain('Feeds: full refresh');
  });
  it('a data release waiting for the morning', () => expect(contentBlock({ ...ready, pendingRelease: true })).toContain('waiting for the morning'));
  it('an automatic merge passes by its pull request, if the commit before it passed', () => {
    const commits: Record<string, { own: boolean | null; pull: boolean | null; parent: string }> = {
      bot: { own: null, pull: true, parent: 'good' }, good: { own: true, pull: null, parent: '' },
      onBad: { own: null, pull: true, parent: 'bad' }, bad: { own: false, pull: null, parent: '' },
      unknown: { own: null, pull: null, parent: 'good' },
    };
    const passed = (sha: string) => passedChecks(sha, (s: string) => commits[s]);
    expect([passed('good'), passed('bot'), passed('bad'), passed('onBad'), passed('unknown')]).toEqual([true, true, false, false, false]);
  });
});

describe('the workflows', () => {
  const site = yml('vercel-daily-deploy.yml'), between = yml('deploy-between-mornings.yml');
  it('asks from the timer for real, only when one could fit; a hand run is a dry run', async () => {
    expect(MORNING_UTC).toEqual(DAILY_DEPLOY_UTC);
    const hours = Array.from({ length: 24 }, (_, h) => h).filter(h => workflowsFor(Date.UTC(2026, 11, 16, h, 5)).includes('deploy-between-mornings.yml'));
    expect(hours).toEqual([0, 1, 2, 3, 4, 16, 17, 18, 19, 20, 21, 22, 23]);
    expect(workflowsFor(Date.UTC(2026, 11, 16, 17, 20))).toEqual(['uptime-check.yml']);
    const ok = vi.fn(async () => new Response(null, { status: 204 }));
    await dispatchDeployBetween({ GITHUB_DISPATCH_TOKEN: 't' }, ok as unknown as typeof fetch);
    expect(JSON.parse((ok.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ ref: 'main', inputs: { dry_run: 'false' } });
    expect(between.on.workflow_dispatch.inputs.dry_run.default).toBe(true);
    expect(24 % GAP_HOURS).toBe(0);
  });
  it('holds the data release queue for the whole deploy, joining only after a look found it empty', () => {
    expect(between.jobs.deploy.concurrency!.group).toBe('atlas-data-release');
    expect(between.jobs.deploy.needs).toBe('look');
    expect(between.jobs.deploy.if).toContain("needs.look.outputs.go == 'true' && !inputs.dry_run");
    expect(between.jobs.look.concurrency).toBeUndefined();
  });
  it('the titles agree, and a pending data release never follows one', () => {
    expect(site['run-name']).toBe(`Site: \${{ inputs.check_only && '${CHECK_ONLY_TITLE.slice(6)}' || inputs.between && '${BETWEEN_TITLE.slice(6)}' || 'daily deploy' }}`);
    expect(yml('publish-pending-release.yml').jobs.publish.if).toContain(`display_title != '${BETWEEN_TITLE}'`);
    expect(read('scripts/vercel-ignore-build.sh')).toContain(BETWEEN_TITLE);
    expect(Object.values(yml('ci.yml').jobs).map(j => j.name)).toContain(CHECKS_NAME);
  });
  it('between mornings it writes no data and leaves an unchanged recorder alone', () => {
    const step = (name: string) => site.jobs.deploy.steps.find(s => s.name === name)!;
    expect(step("Publish the on-demand zones' beta release").if).toContain('!inputs.between');
    expect(step('Deploy the Live recorder Worker').if).toContain('!inputs.between');
    expect(site.jobs['mcp-files'].if).toContain('!inputs.between');
    const recorder = site.jobs['live-recorder'];
    for (const s of [recorder, recorder.steps.find(s => s.name === 'Deploy the Live recorder when its files changed')!]) expect(s.if).not.toContain('between');
    for (const name of ['Call the atlas Deploy Hook (production, main)', 'Deploy the MCP Worker', 'Deploy the atlas-live-read Worker']) expect(step(name).if, name).not.toContain('between');
  });
});

describe('the whole check against a stand-in GitHub', () => {
  const play = (args: string[], over: Partial<Record<'queue' | 'deploys', unknown>> = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'between-'));
    try {
      const morning = { id: 1, display_title: 'Site: daily deploy', status: 'completed', conclusion: 'success', run_started_at: '2026-12-16T10:05:59Z', head_sha: 'old', html_url: 'https://x/1' };
      writeFileSync(join(dir, 'state.json'), JSON.stringify({ deploys: over.deploys ?? [morning], queue: over.queue ?? null }));
      writeFileSync(join(dir, 'gh'), `#!${process.execPath}
const fs = require('fs'), f = ${JSON.stringify(join(dir, 'state.json'))}, s = JSON.parse(fs.readFileSync(f)), a = process.argv.slice(2).join(' '), out = x => console.log(JSON.stringify(x));
if (a.startsWith('workflow run')) { fs.writeFileSync(${JSON.stringify(join(dir, 'started'))}, a); s.deploys.unshift({ id: 2, display_title: '${BETWEEN_TITLE}', status: 'completed', conclusion: 'success', run_started_at: '2026-12-16T17:06:00Z', head_sha: 'new', html_url: 'https://x/2' }); fs.writeFileSync(f, JSON.stringify(s)); }
else if (a.includes('concurrency_groups')) { if (!s.queue) { console.error('gh: Not Found (HTTP 404)'); process.exit(1); } if (s.queue === 'down') { console.error('HTTP 502'); process.exit(1); } out({ group_members: s.queue }); }
else if (a.includes('/workflows/')) out({ workflow_runs: s.deploys });
else if (a.includes('actions/runs/2')) out({ status: 'completed', conclusion: 'success' });
else if (a.includes('check-runs')) out({ check_runs: [{ conclusion: 'success' }] });
else if (a.includes('compare/')) out({ files: [{ filename: 'src/App.tsx' }] });
else if (a.includes('artifacts')) out({ artifacts: [] });
else out({ sha: 'new', parents: [] });
`);
      chmodSync(join(dir, 'gh'), 0o755);
      writeFileSync(join(dir, 'clock.cjs'), `const t = ${at('2026-12-16T17:05:30Z')}; Date.now = () => t;`);
      writeFileSync(join(dir, 'output'), '');
      const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, BETWEEN_DEPLOYS_SLEEP_MS: '1', GITHUB_RUN_ID: '77', GITHUB_OUTPUT: join(dir, 'output'), GITHUB_STEP_SUMMARY: '' };
      let code = 0, out = '';
      try { out = execFileSync(process.execPath, ['-r', join(dir, 'clock.cjs'), join(ROOT, '.github/scripts/between-deploys.mjs'), ...args], { env, encoding: 'utf8', stdio: 'pipe' }); } catch (e) { code = (e as { status: number }).status; }
      let started = ''; try { started = readFileSync(join(dir, 'started'), 'utf8'); } catch { /* nothing started */ }
      return { code, out, started, go: readFileSync(join(dir, 'output'), 'utf8').trim() };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  it('a look says go and starts nothing', () => {
    expect(play([])).toMatchObject({ code: 0, go: 'go=true', started: '' });
  });
  it('--start starts one deploy and waits for its end, with only itself in the queue', () => {
    const r = play(['--start'], { queue: [{ status: 'in_progress', run_name: 'me', run_html_url: 'https://x/actions/runs/77' }] });
    expect(r.started).toBe('workflow run vercel-daily-deploy.yml --repo Transit-Atlas/Atlas --ref main -f between=true');
    expect(r.out).toContain('The deploy ended: success.');
  });
  it('--start looks again: a refresh that got in first stops it', () => {
    const r = play(['--start'], { queue: [{ status: 'in_progress', run_name: 'Feeds: full refresh', run_html_url: 'https://x/actions/runs/5' }] });
    expect(r).toMatchObject({ code: 0, started: '' });
    expect(r.out).toContain('A data job is running: Feeds: full refresh');
  });
  it('a queue it can\'t read stops it with an error', () => {
    expect(play(['--start'], { queue: 'down' })).toMatchObject({ code: 1, started: '' });
  });
});
