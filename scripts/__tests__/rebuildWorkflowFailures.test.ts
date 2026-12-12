import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-4355 (#2225): a dry run whose feed switch wasn't built, or a publish whose index rebuild failed, ends red instead of a
// warning on a green run (proof run 47703677151 refused gost and still went green).
const wf = readFileSync('.github/workflows/rebuild-release.yml', 'utf8');
const code = wf.split('\n').filter(line => !line.trim().startsWith('#')).join('\n');
const step = (name: string) => code.slice(code.indexOf(`- name: ${name}`)).split(/\n {6}- name: /)[0];

describe('rebuild workflow failures end red (CIV-4355)', () => {
  it('turns no failure into a bare warning', () => {
    expect(code).not.toMatch(/\|\|\s*echo\s+"?::warning/);
  });
  it('fails the dry run when a feed switch is not built', () => {
    const feed = step('Reprocess each feed switch on its new feed (dry run)');
    expect(feed).toMatch(/id: feedswitch/);
    expect(feed).toMatch(/refused=/);
    expect(step('Fail on real errors')).toMatch(/if: always\(\) && \(steps\.summary\.outputs\.fatal != '' \|\| steps\.feedswitch\.outputs\.refused != ''\)/);
  });
  it('saves the stamps, then fails the publish run, when the index rebuild fails', () => {
    expect(step('Save the stamped files')).toMatch(/index_failed=true/);
    const last = code.slice(code.lastIndexOf('\n      - name: '));
    expect(last).toMatch(/Fail when the index rebuild failed[\s\S]*steps\.stamps\.outputs\.index_failed == 'true'[\s\S]*exit 1/);
  });
  // #2353, #2358: stamps that end a no-feed-end exception left AGENCY_EXCEPTIONS.md stale, so the stamp PR failed CI's check.
  it('rebuilds the agency exceptions list with the stamps, before they are saved, and fails red if it cannot', () => {
    const save = step('Save the stamped files');
    expect(save).toMatch(/if ! npm run build:agency-exceptions; then[\s\S]*index_failed=true[\s\S]*fi/);
    expect(save.indexOf('build:agency-exceptions')).toBeLessThan(save.indexOf('git diff --cached --binary'));
  });
});

// CIV-4901 (run 48355393024): the base side's tippecanoe install failed on a stale package list, and the compare job then
// went green with nothing to compare.
describe('dry runs fail when a side is not built (CIV-4901)', () => {
  it('updates the package list before every apt install', () => {
    for (const f of ['rebuild-release.yml', 'refresh-feeds.yml', 'coverage-grid.yml']) {
      const text = readFileSync(`.github/workflows/${f}`, 'utf8');
      for (const line of text.split('\n').filter(l => /apt-get install/.test(l) && !l.trim().startsWith('#'))) expect(line, f).toMatch(/apt-get update[^&]*&&[^\n]*apt-get install/);
    }
  });
  it('compares only when both sides left a report and agency files', () => {
    const tag = readFileSync('.github/workflows/dryrun-tag.yml', 'utf8');
    const compare = tag.slice(tag.indexOf('- name: Compare the change with its base'));
    expect(compare).toMatch(/for side in base change[\s\S]*tmp\/compare\/\$side\/report[\s\S]*tmp\/compare\/\$side\/agencies[\s\S]*exit 1[\s\S]*compare-dry-runs\.ts/);
  });
});
