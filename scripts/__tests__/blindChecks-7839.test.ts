import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { handedOverList, HISTORY_AGENCY_LIST_PATH } from '../build/build-history-agency-list';
import { historyListBehind, HISTORY_LIST_ARTIFACT, lastListRun, loadHealthData, orProblem, PAGES_GRACE_MS, pagesBehind, unreadProblems } from '../ops/health-check';
import { readHealthData } from '../ops/health-data';
import { writePublishedHistoryList } from '../ops/history-list';

// CIV-7839: the public address refuses GitHub's machines, so three daily checks saw nothing and said little about it.
const NOW = Date.parse('2026-12-28T11:20:00Z');
const workflow = (file: string) => readFileSync(`.github/workflows/${file}`, 'utf8');

describe('the daily checks that went blind when a read was refused (CIV-7839)', () => {
  it('a refused or missing file is a problem by name, and the others are still read', async () => {
    const data = await readHealthData(async key => {
      if (key === 'atlas/release.json') return '{"releaseId":"release-a"}';
      if (key === 'atlas/release-history.json') return null;
      throw new Error('Access Denied');
    }, async () => { throw new Error('Access Denied'); });
    expect(data.releasePublishedAt).toBeUndefined();
    expect(data.release.text).toBe('{"releaseId":"release-a"}');
    expect(unreadProblems(data)).toEqual([
      "Not checked: the list of past releases couldn't be read from storage (atlas/release-history.json isn't there)",
      "Not checked: the list of agencies with History couldn't be read from storage (Access Denied)",
    ]);
    expect(unreadProblems(loadHealthData('/nowhere.json'))).toHaveLength(3);
    expect(unreadProblems({ release: { text: '' }, history: { text: '' }, historyAgencies: { text: '' } })).toEqual([]);
  });

  it('raises agency pages behind the live release, once its pages have had time to reach main', () => {
    const live = (age: number) => JSON.stringify({ releaseId: 'release-b', generatedAt: new Date(NOW - age).toISOString() });
    expect(pagesBehind('release-a', live(PAGES_GRACE_MS), NOW)).toContain('are from release-a, but the site serves release-b');
    expect(pagesBehind('release-a', live(PAGES_GRACE_MS - 1), NOW)).toBeNull();
    // A release built days ago and published an hour ago isn't late yet.
    expect(pagesBehind('release-a', live(9 * PAGES_GRACE_MS), NOW, new Date(NOW - 3_600_000).toISOString())).toBeNull();
    expect(pagesBehind('release-b', live(PAGES_GRACE_MS), NOW)).toBeNull();
    expect(pagesBehind(undefined, live(PAGES_GRACE_MS), NOW)).toContain('no releaseId');
  });

  it('raises an out-of-date History list only when the site may have been built with it', () => {
    expect(historyListBehind(['a', 'b'], ['b', 'c'], false)).toContain('(missing c; still naming a): the last deploy couldn\'t fetch');
    expect(historyListBehind(['a'], ['a', 'c'], null)).toContain("couldn't be read");
    expect(historyListBehind(['a'], ['a', 'c'], true)).toBeNull();
    expect(historyListBehind(['a', 'b'], ['b', 'a'], false)).toBeNull();
  });

  it('a damaged file is a problem and never ends the health check', async () => {
    expect(await orProblem('the pages', () => pagesBehind('release-a', '<html>', NOW))).toEqual([expect.stringMatching(/^Not checked: the pages \(/)]);
    expect(await orProblem('the pages', () => null)).toEqual([]);
  });

  it('looks at the last deploy that fetches the list, not a check-only run or one just started', () => {
    const run = (id: number, title: string, minutes: number) => ({ id, display_title: `Site: ${title}`, created_at: new Date(NOW - minutes * 60_000).toISOString() });
    expect(lastListRun([run(4, 'daily deploy', 2), run(3, 'recorder check only', 30), run(2, 'deploy between mornings', 75), run(1, 'daily deploy', 900)], NOW)).toBe(2);
    expect(lastListRun([], NOW)).toBeNull();
  });

  it('a missing or empty History file fails the job and leaves the saved list alone', async () => {
    const before = readFileSync(HISTORY_AGENCY_LIST_PATH, 'utf8');
    await expect(writePublishedHistoryList(async () => null)).rejects.toThrow("isn't in storage");
    await expect(writePublishedHistoryList(async () => '[]')).rejects.toThrow('names no agency');
    expect(readFileSync(HISTORY_AGENCY_LIST_PATH, 'utf8')).toBe(before);
  });

  it('a build takes only a real list from the deploy', () => {
    const dir = mkdtempSync(join(tmpdir(), 'history-list-'));
    try {
      const file = join(dir, 'list.json');
      expect(handedOverList(file)).toBeNull();
      for (const bad of ['', '{}', '{"slugs":[]}', '{"slugs":[1]}']) { writeFileSync(file, bad); expect(handedOverList(file)).toBeNull(); }
      writeFileSync(file, '{"minYears":10,"slugs":["ttc"]}');
      expect(handedOverList(file)).toBe('{"minYears":10,"slugs":["ttc"]}');
      expect(handedOverList(undefined)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('site builds and CI get no storage keys; the deploy hands the list over from a job of its own', () => {
    for (const file of ['cloudflare-site-test.yml', 'ci.yml']) expect(workflow(file)).not.toMatch(/secrets\.R2_/);
    const deploy = workflow('vercel-daily-deploy.yml');
    const job = deploy.slice(deploy.indexOf('\n  history-list:'), deploy.indexOf('\n  cloudflare-site:'));
    expect(job).toContain(`name: ${HISTORY_LIST_ARTIFACT}\n`);
    expect(workflow('cloudflare-site-test.yml')).toContain(`name: ${HISTORY_LIST_ARTIFACT}\n`);
    expect(job).toContain('secrets.R2_RO_ACCESS_KEY_ID');
    expect(job).toContain('run: npx tsx scripts/ops/history-list.ts\n');
    // The builds' own script has no way to storage: it names no key and no pipeline file.
    expect(readFileSync('scripts/build/build-history-agency-list.ts', 'utf8')).not.toMatch(/R2_ACCESS_KEY|pipeline\/r2/);
    expect(job).not.toContain('secrets.R2_ACCESS_KEY_ID');
    expect(deploy.match(/needs: \[deploy, history-list\]/g)).toHaveLength(3);
    expect(workflow('cloudflare-site-test.yml')).toContain('ATLAS_HISTORY_LIST: ${{ runner.temp }}/history-list/history-agencies.json');
  });
});
