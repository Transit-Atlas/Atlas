/**
 * 2026-12-13: four dispatches of live-report-refresh shared one concurrency group, and GitHub keeps one pending run per
 * group, so each replaced the last (the CIV-5237 trial, the CIV-5478 study and CIV-5435's before run were cancelled
 * unstarted). A publish keeps its own one-at-a-time group; a no-publish or dry run gets a group of its own run.
 * refresh-feeds grouped no-write runs by ref only, and history-supersede grouped all dry runs together, so both had
 * the same flaw; both now key the no-write side by ref and run id too.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const groupOf = (file: string) => readFileSync(`.github/workflows/${file}`, 'utf8').match(/^concurrency:\n {2}group: (.+)\n {2}cancel-in-progress: false$/m)?.[1];
// Job level, indented one more step in (history-supersede's supersede job).
const jobGroupOf = (file: string) => readFileSync(`.github/workflows/${file}`, 'utf8').match(/^ {4}concurrency:\n {6}group: (.+)\n {6}cancel-in-progress: false$/m)?.[1];

describe('Runs that write nothing get their own group and never replace a run that writes or each other', () => {
  it('live-report-refresh: publish in its group, no-publish keyed by ref and run id', () => {
    expect(groupOf('live-report-refresh.yml')).toBe("${{ (github.event_name == 'schedule' || inputs.mode == 'publish') && 'live-report-refresh' || format('live-report-no-publish-{0}-{1}', github.ref, github.run_id) }}");
  });
  it('studio-live-refresh: publish in its group, dry run keyed by ref and run id', () => {
    expect(groupOf('studio-live-refresh.yml')).toBe("${{ (github.event_name == 'schedule' || inputs.mode == 'publish') && 'studio-live-refresh' || format('studio-live-dry-run-{0}-{1}', github.ref, github.run_id) }}");
  });
  it('refresh-feeds: write in the data-release group, no-write keyed by ref and run id', () => {
    expect(groupOf('refresh-feeds.yml')).toBe("${{ inputs.mode == 'write' && 'atlas-data-release' || format('refresh-no-write-{0}-{1}', github.ref, github.run_id) }}");
  });
  it('history-supersede: write in the data-release group, dry run keyed by ref and run id', () => {
    expect(jobGroupOf('history-supersede.yml')).toBe("${{ inputs.mode == 'write' && 'atlas-data-release' || format('history-supersede-dry-run-{0}-{1}', github.ref, github.run_id) }}");
  });
  it('history-rebuild: each run\'s dry runs are keyed by ref, run id and agency; write stays in the data-release group (CIV-6183)', () => {
    const yml = readFileSync('.github/workflows/history-rebuild.yml', 'utf8');
    expect(yml).toContain('group: history-rebuild-dry-run-${{ github.ref }}-${{ github.run_id }}-${{ matrix.slug }}\n');
    expect(yml).not.toMatch(/group: history-rebuild-dry-run-\$\{\{ matrix\.slug \}\}\n/);
  });
  it('only a publish writes: the publish and mcp-live jobs need publish (or the schedule) on main', () => {
    const yml = readFileSync('.github/workflows/live-report-refresh.yml', 'utf8');
    expect(yml).toContain("if: github.ref == 'refs/heads/main' && (inputs.mode == 'publish' || github.event_name == 'schedule')");
    expect(yml).toContain("github.ref == 'refs/heads/main' && (inputs.mode == 'publish' || github.event_name == 'schedule')\n");
    expect(readFileSync('.github/workflows/studio-live-refresh.yml', 'utf8')).toContain("if: always() && env.MODE == 'publish'");
  });
});
