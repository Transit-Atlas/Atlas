import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

// A pushed tag must start at most one workflow. dryrun-tag.yml deletes its tag when it ends, so a History test tag
// under dryrun/ started two full rebuilds beside the History run, and legs still queued then failed checkout by tag
// name. History test runs use their own histdry/ prefix and check out the commit (github.sha), never the tag name;
// ordinary rebuild dry runs keep dryrun/<civ-id>-<word> exactly as before. No two workflows answer to the same tag
// pattern unless the pair is listed in INTENTIONAL_OVERLAPS on purpose.
const DIR = join(import.meta.dirname, '../../.github/workflows');
const files = readdirSync(DIR).filter(f => f.endsWith('.yml')).sort();
const textOf = new Map(files.map(f => [f, readFileSync(join(DIR, f), 'utf8')]));
type Trigger = { push?: { tags?: string | string[] } };
const tagsOf = (f: string): string[] => {
  const tags = (load(textOf.get(f)!) as { on?: Trigger }).on?.push?.tags;
  return tags == null ? [] : (Array.isArray(tags) ? tags : [tags]).map(String);
};

// GitHub tag patterns: `*` matches any run of characters except `/`, `**` matches any run at all.
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const patternRe = (pattern: string) =>
  new RegExp(`^${pattern.split('**').map(part => part.split('*').map(escapeRe).join('[^/]*')).join('.*')}$`);
const matches = (patterns: string[], tag: string) => {
  let hit = false;
  for (const p of patterns) {
    if (p.startsWith('!')) { if (patternRe(p.slice(1)).test(tag)) hit = false; }
    else if (patternRe(p).test(tag)) hit = true;
  }
  return hit;
};
const exampleOf = (pattern: string) => pattern.split('**').join('x').split('*').join('x');

// Pairs that answer to the same tag on purpose. Add one only when both workflows must start on the same tag.
const INTENTIONAL_OVERLAPS: string[] = [];

const overlaps = () => {
  const found: string[] = [];
  for (let i = 0; i < files.length; i++) {
    for (let j = i + 1; j < files.length; j++) {
      const a = tagsOf(files[i]);
      const b = tagsOf(files[j]);
      if (!a.length || !b.length) continue;
      const examples = [...a, ...b].filter(p => !p.startsWith('!')).map(exampleOf);
      if (examples.some(t => matches(a, t) && matches(b, t))) found.push(`${files[i]} + ${files[j]}`);
    }
  }
  return found;
};

const HISTDRY_WORKFLOWS = [
  'feed-probe-511.yml',
  'history-backfill.yml',
  'history-notrip-sidecars.yml',
  'history-rebuild.yml',
  'history-v1-grade-reread.yml',
];

describe('workflow tag prefixes', () => {
  it('no two workflows answer to the same tag pattern unless listed on purpose', () => {
    expect(overlaps()).toEqual(INTENTIONAL_OVERLAPS);
  });

  it('the rebuild dry run still answers to every dryrun/ tag and nothing else', () => {
    expect(tagsOf('dryrun-tag.yml')).toEqual(['dryrun/**']);
  });

  it('History test runs answer only to histdry/ tags and check out the commit, not the tag name', () => {
    for (const f of HISTDRY_WORKFLOWS) {
      const tags = tagsOf(f);
      expect(tags.length, f).toBeGreaterThan(0);
      for (const p of tags) expect(p.startsWith('histdry/'), `${f}: ${p}`).toBe(true);
      expect(textOf.get(f)!, f).not.toContain('dryrun/civ-');
      expect(textOf.get(f)!, f).not.toContain('|| github.ref');
    }
  });
});
