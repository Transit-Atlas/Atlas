import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-3293: the coverage study runs in this public repo only because its Actions are free. Its results never land here:
// every artifact keeps for 1 day, nothing goes on the public run page, and the workflow can't commit or push.
const wf = readFileSync('.github/workflows/coverage-grid.yml', 'utf8');
const code = wf.split('\n').filter(line => !line.trim().startsWith('#')).join('\n');

describe('coverage grid workflow (CIV-3293)', () => {
  it('keeps every artifact for 1 day', () => {
    const uploads = code.split('actions/upload-artifact').slice(1);
    expect(uploads.length).toBeGreaterThan(0);
    for (const u of uploads) expect(u.match(/retention-days:\s*(\d+)/)?.[1]).toBe('1');
  });
  it('installs packages in every job that runs the study (it loads rule files through tsx)', () => {
    const jobs = code.split(/\n  (?=[a-z-]+:\n)/).slice(1);
    const running = jobs.filter(j => /node \$STUDY|cd \$STUDY/.test(j));
    expect(running.length).toBeGreaterThanOrEqual(3);
    for (const j of running) expect([j.split(':')[0], /npm ci/.test(j)]).toEqual([j.split(':')[0], true]);
  });
  it('writes no figures to the public run page and never commits', () => {
    expect(code).not.toMatch(/GITHUB_STEP_SUMMARY/);
    expect(code).not.toMatch(/git (commit|push)|contents: write/);
  });
  it('gives US states a mirror after Geofabrik, and fails the inputs step by name when no extract came (CIV-5859)', () => {
    expect(code).toMatch(/const osm2 = ca \? [^\n]+ : us2;/);
    expect(code).toContain("['us-south', 'us-west', 'us-midwest', 'us-northeast']");
    expect(code).toContain('for u in $OSM_URL_2; do');
    expect(code).toMatch(/! get_osm; then[\s\S]*?::error::No OSM extract[\s\S]*?exit 1/);
  });
});
