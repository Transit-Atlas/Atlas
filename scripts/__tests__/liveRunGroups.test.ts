/**
 * 2026-12-13: four dispatches of live-report-refresh shared one concurrency group, and GitHub keeps one pending run per
 * group, so each replaced the last (the CIV-5237 trial, the CIV-5478 study and CIV-5435's before run were cancelled
 * unstarted). A publish keeps its own one-at-a-time group; a no-publish or dry run gets a group of its own run.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const groupOf = (file: string) => readFileSync(`.github/workflows/${file}`, 'utf8').match(/^concurrency:\n {2}group: (.+)\n {2}cancel-in-progress: false$/m)?.[1];

describe('Live report and Studio Live study runs never replace a publish or each other', () => {
  it('live-report-refresh: publish in its group, no-publish keyed by ref and run id', () => {
    expect(groupOf('live-report-refresh.yml')).toBe("${{ (github.event_name == 'schedule' || inputs.mode == 'publish') && 'live-report-refresh' || format('live-report-no-publish-{0}-{1}', github.ref, github.run_id) }}");
  });
  it('studio-live-refresh: publish in its group, dry run keyed by ref and run id', () => {
    expect(groupOf('studio-live-refresh.yml')).toBe("${{ (github.event_name == 'schedule' || inputs.mode == 'publish') && 'studio-live-refresh' || format('studio-live-dry-run-{0}-{1}', github.ref, github.run_id) }}");
  });
  it('only a publish writes: the publish and mcp-live jobs need publish (or the schedule) on main', () => {
    const yml = readFileSync('.github/workflows/live-report-refresh.yml', 'utf8');
    expect(yml).toContain("if: github.ref == 'refs/heads/main' && (inputs.mode == 'publish' || github.event_name == 'schedule')");
    expect(yml).toContain("github.ref == 'refs/heads/main' && (inputs.mode == 'publish' || github.event_name == 'schedule')\n");
    expect(readFileSync('.github/workflows/studio-live-refresh.yml', 'utf8')).toContain("if: always() && env.MODE == 'publish'");
  });
});
