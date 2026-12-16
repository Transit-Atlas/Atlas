import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-4914 (#2336): every bot agency-pages PR rewrites the files that follow from agency-pages.json with current main's
// code before CI runs on it, and main rederives them after agency-pages.json lands, so a PR built on an older commit
// can't leave atlas-coverage.json counted by older rules.
const BOT_PR_WORKFLOWS = ['refresh-feeds.yml', 'publish-built-release.yml', 'publish-pending-release.yml'];
const read = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8');

describe('the agency page files follow main (CIV-4914)', () => {
  it.each(BOT_PR_WORKFLOWS)('%s rederives them on the PR branch before CI is dispatched', name => {
    const wf = read(name);
    const rederive = wf.indexOf('rederive-agency-files.sh automation/agency-pages');
    const ci = wf.indexOf('gh workflow run ci.yml --ref automation/agency-pages');
    expect(rederive).toBeGreaterThan(wf.indexOf('Open agency pages pull request'));
    expect(ci).toBeGreaterThan(rederive);
  });

  it('main rederives them after agency-pages.json changes, through the same build mode', () => {
    const wf = read('agency-derived-files.yml');
    expect(wf).toMatch(/paths:\s*\n\s*- shared\/data\/agency-pages\.json/);
    expect(wf).toContain('build-agency-page-summaries.ts --derived-only');
    expect(readFileSync('.github/scripts/rederive-agency-files.sh', 'utf8')).toContain('build-agency-page-summaries.ts --derived-only');
  });

  it('a failed auto-merge fails the run instead of passing quietly', () => {
    const wf = read('agency-derived-files.yml');
    const step = wf.slice(wf.indexOf('- name: Auto-merge once checks pass'));
    expect(step).not.toContain('continue-on-error');
  });

  it('the rederived files include atlas-coverage.json everywhere', () => {
    for (const f of ['.github/workflows/agency-derived-files.yml', '.github/scripts/rederive-agency-files.sh']) {
      expect(readFileSync(f, 'utf8'), f).toContain('shared/data/atlas-coverage.json');
    }
  });
});
