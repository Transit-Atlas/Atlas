import { describe, expect, it } from 'vitest';
import { PUBLISH_WORKFLOWS, liveLine, publisherOf, readPublishes, runPublish } from '../../.github/scripts/check-data-landed.mjs';
import { weekState } from '../../.github/scripts/start-weekly-refresh.mjs';
import { existsSync, readFileSync } from 'node:fs';

/**
 * CIV-7431: the data check says which release is live, the run that published it and when, and the weekly starter names the
 * run by the same rule. On Dec 15 the held refresh (49429917928) went live through a by-hand publish (49468954660); the
 * publish-pending run of that week's mornings ends green with its publish step skipped, and used to be named.
 */
const url = (id: number) => `https://github.com/Transit-Atlas/Atlas/actions/runs/${id}`;
const pointer = { releaseId: 'release-mxo1jbcv', generatedAt: '2026-12-14T08:50:00Z' };
const run = (id: number, created_at: string, updated_at: string) => ({ id, created_at, updated_at, html_url: url(id) });
const RUNS: Record<string, { run: ReturnType<typeof run>; step: { name: string; conclusion: string; completed_at: string } }[]> = {
  'refresh-feeds.yml': [{ run: run(49429917928, '2026-12-14T06:05:40Z', '2026-12-14T09:10:00Z'), step: { name: 'Publish verified data release', conclusion: 'failure', completed_at: '2026-12-14T09:05:00Z' } }],
  'publish-pending-release.yml': [{ run: run(1, '2026-12-15T10:26:00Z', '2026-12-15T10:27:00Z'), step: { name: 'Publish the pending release', conclusion: 'skipped', completed_at: '2026-12-15T10:26:41Z' } }],
  'publish-built-release.yml': [{ run: run(49468954660, '2026-12-15T05:11:20Z', '2026-12-15T05:22:47Z'), step: { name: 'Publish the built release', conclusion: 'success', completed_at: '2026-12-15T05:19:21Z' } }],
};
/** GitHub's answers for RUNS: a workflow's run list, or one run's jobs. */
const read = (...args: string[]) => {
  const path = args[args.length - 1];
  const file = /workflows\/([^/]+)\/runs/.exec(path)?.[1];
  if (file) return [{ workflow_runs: (RUNS[file] ?? []).map(r => r.run) }];
  const id = Number(/runs\/(\d+)\/jobs/.exec(path)?.[1]);
  return { jobs: [{ steps: Object.values(RUNS).flat().filter(r => r.run.id === id).map(r => r.step) }] };
};

describe('the live release line (CIV-7431)', () => {
  it('names the release, the run that published a held refresh later, and when', () => {
    expect(liveLine(pointer, readPublishes('Transit-Atlas/Atlas', pointer, read))).toBe(`Live release release-mxo1jbcv, built 2026-12-14 08:50 UTC, published by ${url(49468954660)} at 2026-12-15 05:19 UTC.`);
  });
  it('the weekly starter names the same run, not the newer green run that published nothing', () => {
    const mine = { status: 'completed', conclusion: 'failure', createdAt: '2026-12-14T06:05:40Z', url: url(49429917928) };
    const why = weekState(mine, pointer, readPublishes('Transit-Atlas/Atlas', pointer, read));
    expect(why).toContain(`published by ${url(49468954660)} at 2026-12-15 05:19 UTC`);
    expect(why).not.toContain(url(1));
  });
  it('counts a run as a publisher only when its publish step succeeded', () => {
    const wf = PUBLISH_WORKFLOWS[0], r = run(2, '', '');
    for (const conclusion of ['skipped', 'failure', 'cancelled']) expect(runPublish(wf, r, [{ name: wf.publish, conclusion, completed_at: '2026-12-15T05:00:00Z' }])).toBeNull();
    expect(runPublish(wf, r, [])).toBeNull();
    expect(runPublish(wf, r, [{ name: wf.publish, conclusion: 'success', completed_at: '2026-12-15T05:00:00Z' }])).toEqual({ url: url(2), publishedAt: '2026-12-15T05:00:00Z' });
  });
  it('takes the first publish after the release was built, not one from before it', () => {
    const at = (publishedAt: string) => ({ url: publishedAt, publishedAt });
    expect(publisherOf(pointer, [at('2026-12-16T00:00:00Z'), at('2026-12-14T08:00:00Z'), at('2026-12-15T00:00:00Z')])?.url).toBe('2026-12-15T00:00:00Z');
    expect(publisherOf(pointer, [at('2026-12-14T08:00:00Z')])).toBeNull();
  });
  it("says so when no run is found, when GitHub can't be read, and when the live release can't be read", () => {
    expect(liveLine(pointer, [])).toContain('and no run that published it was found.');
    expect(liveLine(pointer, readPublishes('Transit-Atlas/Atlas', pointer, () => { throw new Error('HTTP 502'); }))).toContain("couldn't be read.");
    expect(liveLine(null, [])).toBe("The live release couldn't be read.");
  });
  it('every publishing workflow exists and still has the step it is read by', () => {
    for (const { file, publish } of PUBLISH_WORKFLOWS) {
      expect(existsSync(`.github/workflows/${file}`), file).toBe(true);
      expect(readFileSync(`.github/workflows/${file}`, 'utf8')).toContain(`- name: ${publish}\n`);
    }
  });
});
