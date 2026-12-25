import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FULL_REFRESH_TITLE, decide, weekState } from '../../.github/scripts/start-weekly-refresh.mjs';

/**
 * CIV-6348: on Dec 17 the starter said "this week's refresh already ran (failure)" for run 49429917928, whose release the
 * gate held and a by-hand publish then put live on Dec 15 (run 49468954660). It was passed on as a lost week. Ryan: "rather
 * than issue a correction, let's correct wherever the incorrect data was from". The message now says the week's final state.
 */
const MONDAY = Date.UTC(2026, 11, 14, 6, 0);
const held = { id: 49429917928, title: FULL_REFRESH_TITLE, event: 'workflow_dispatch', createdAt: '2026-12-14T06:05:40Z', updatedAt: '2026-12-14T09:10:00Z', status: 'completed', conclusion: 'failure', url: 'https://github.com/Transit-Atlas/Atlas/actions/runs/49429917928' };
const publishedLater = { url: 'https://github.com/Transit-Atlas/Atlas/actions/runs/49468954660', publishedAt: '2026-12-15T05:19:21Z' };

describe("the weekly refresh starter says the week's final state (CIV-6348)", () => {
  it('a held refresh published later reads as published, with the release, the run that published it and when', () => {
    const why = decide([held], MONDAY, MONDAY + 3 * 86_400_000, { releaseId: 'release-mxo1jbcv', generatedAt: '2026-12-14T08:50:00Z' }, [publishedLater]).why;
    expect(why).toContain('Its data is live (published later): release release-mxo1jbcv');
    expect(why).toContain('published by https://github.com/Transit-Atlas/Atlas/actions/runs/49468954660 at 2026-12-15 05:19 UTC');
    expect(why).not.toMatch(/nothing from it is live/i);
  });
  it('a failed refresh with nothing newer live says so, naming the older live release', () => {
    expect(weekState(held, { releaseId: 'release-old', generatedAt: '2026-12-08T07:00:00Z' }, [])).toContain('Nothing from it is live: the live release release-old was built 2026-12-08 07:00 UTC, before this refresh.');
  });
  it('a refresh that published itself names its own run', () => {
    const ok = { ...held, conclusion: 'success' };
    expect(weekState(ok, { releaseId: 'release-new', generatedAt: '2026-12-14T08:50:00Z' }, [{ url: held.url, publishedAt: '2026-12-14T09:10:00Z' }])).toBe(`This week's refresh already ran (success): ${held.url}. Its data is live: release release-new, built 2026-12-14 08:50 UTC, published by ${held.url} at 2026-12-14 09:10 UTC.`);
  });
  it("says it can't tell when the pointer couldn't be read, rather than guessing", () => {
    expect(weekState(held, null, [publishedLater])).toContain("The live release couldn't be read");
  });
  // CIV-7431: the newest green publish-pending or rebuild run was named, whether or not it had published anything.
  it('names no run rather than a guess when none published it', () => {
    const live = { releaseId: 'release-mxo1jbcv', generatedAt: '2026-12-14T08:50:00Z' };
    for (const publishes of [[], null]) expect(weekState({ ...held, conclusion: 'success' }, live, publishes)).toContain('; the run that published it was not found.');
  });
  it('the Monday workflow hands the starter the live pointer, read with the read-only keys', () => {
    const yml = readFileSync('.github/workflows/refresh-monday.yml', 'utf8');
    expect(yml).toContain('RELEASE_POINTER_FILE: ${{ runner.temp }}/release.json');
    expect(yml).toContain('secrets.R2_RO_ACCESS_KEY_ID');
    expect(yml).not.toMatch(/secrets\.R2_ACCESS_KEY_ID/);
  });
});
