import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { changedFeedUrls, type FeedConfig } from '../ops/feed-switch-zips';

// CIV-3952 (CIV-3948 c): the rebuild dry run reads a switched agency's new feed instead of its archive.
const map = (rows: FeedConfig[]) => new Map(rows.map(r => [r.slug!, r]));

describe('feed switches for the dry run (CIV-3952)', () => {
  it('lists agencies whose feedUrl changed or is new, hidden ones included, and nothing else', () => {
    const base = map([
      { slug: 'lowell', feedUrl: 'https://old.example/lowell.zip', shows: 'mac' },
      { slug: 'ttc', feedUrl: 'https://ttc.example/gtfs.zip' },
      { slug: 'gone', feedUrl: 'https://gone.example/gtfs.zip' },
      { slug: 'dropped-url', feedUrl: 'https://x.example/a.zip' },
    ]);
    const head = map([
      { slug: 'lowell', feedUrl: 'https://lrta.example/gtfs.zip', shows: 'mac' },
      { slug: 'ttc', feedUrl: ' https://ttc.example/gtfs.zip ' },
      { slug: 'brand-new', feedUrl: 'https://new.example/gtfs.zip' },
      { slug: 'dropped-url', feedUrl: null },
    ]);
    expect(changedFeedUrls(head, base)).toEqual([
      { slug: 'brand-new', from: null, to: 'https://new.example/gtfs.zip', hidden: false },
      { slug: 'lowell', from: 'https://old.example/lowell.zip', to: 'https://lrta.example/gtfs.zip', hidden: true },
    ]);
  });

  it('the dry run reads the switched zips, and only the dry run does', () => {
    const yml = readFileSync('.github/workflows/rebuild-release.yml', 'utf8');
    const dryRun = yml.slice(yml.indexOf('\n  dry-run:'), yml.indexOf('\n  publish:'));
    const publish = yml.slice(yml.indexOf('\n  publish:'));
    expect(dryRun).toContain('scripts/ops/feed-switch-zips.ts');
    expect(dryRun).toContain('ATLAS_LOCAL_ARCHIVE_DIR: ${{ steps.feeds.outputs.dir }}');
    expect(publish).not.toContain('feed-switch');
    expect(publish).not.toContain('ATLAS_LOCAL_ARCHIVE_DIR');
  });

  it('a new agency in the change is built by the feed-switch step and reaches the change side\'s agency JSON (CIV-4317)', () => {
    const yml = readFileSync('.github/workflows/rebuild-release.yml', 'utf8');
    // A new agency has never been refreshed, so the switch step must let it through; the full reprocess still skips it.
    expect(yml).toMatch(/reprocess-derived-artifacts\.ts "\$\{args\[@\]\}" --include-hidden --include-unrefreshed/);
    const collect = yml.slice(yml.indexOf("- name: Collect every agency's route JSON"), yml.indexOf("- name: Upload every agency's route JSON"));
    expect(collect).toContain('tmp/feed-switch/out/derived/*/');
  });

  it('every flag the workflow passes to reprocess-derived-artifacts is one the script accepts (CIV-4317: the first proof run was refused)', () => {
    const yml = readFileSync('.github/workflows/rebuild-release.yml', 'utf8');
    const script = readFileSync('pipeline/reprocess-derived-artifacts.ts', 'utf8');
    const known = script.slice(script.indexOf('assertKnownFlags('), script.indexOf('});', script.indexOf('assertKnownFlags(')));
    const passed = [...yml.matchAll(/reprocess-derived-artifacts\.ts[^\n]*/g)].flatMap(m => m[0].match(/--[a-z][a-z-]*/g) ?? []);
    expect(passed).toContain('--include-unrefreshed');
    for (const flag of new Set(passed)) expect(known, flag).toContain(`'${flag}'`);
  });
});
