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

// One example per pattern is not enough: `*-ci` and `histdry-*` share the tag `histdry-ci`, which neither
// pattern's own example (`x-ci`, `histdry-x`) is, so both workflows would start and the old check stayed quiet.
// witnessOf aligns a pair of patterns token by token and builds a tag both answer to, when one exists: a `*`
// token may swallow a literal from the other side (never `/`), a `**` token may swallow any literal, and a star
// may swallow nothing. The built tag is then checked through the full pattern lists, exclusions included.
const tokenize = (pattern: string): string[] => {
  const out: string[] = [];
  let i = 0;
  while (i < pattern.length) {
    if (pattern[i] === '*') {
      if (pattern[i + 1] === '*') { out.push('**'); i += 2; }
      else { out.push('*'); i += 1; }
    } else { out.push(pattern[i]); i += 1; }
  }
  return out;
};
const witnessOf = (p: string, q: string): string | null => {
  const a = tokenize(p);
  const b = tokenize(q);
  const seen = new Set<string>(['0,0']);
  const queue: [number, number, string][] = [[0, 0, '']];
  const push = (i: number, j: number, w: string) => {
    const key = `${i},${j}`;
    if (!seen.has(key)) { seen.add(key); queue.push([i, j, w]); }
  };
  while (queue.length) {
    const [i, j, w] = queue.shift()!;
    if (i === a.length && j === b.length) return w;
    const ta = a[i];
    const tb = b[j];
    if (ta === '*' || ta === '**') push(i + 1, j, w);
    if (tb === '*' || tb === '**') push(i, j + 1, w);
    if (ta === undefined || tb === undefined) continue;
    const aStar = ta === '*' || ta === '**';
    const bStar = tb === '*' || tb === '**';
    if (!aStar && !bStar) { if (ta === tb) push(i + 1, j + 1, w + ta); }
    else if (!aStar && bStar) { if (tb === '**' || ta !== '/') push(i + 1, j, w + ta); }
    else if (aStar && !bStar) { if (ta === '**' || tb !== '/') push(i, j + 1, w + tb); }
    // Both stars: swallowing a character together only makes the tag longer, and skipping one star at a time
    // reaches every later position, so no both-stars step is needed to find a shared tag.
  }
  return null;
};
const positivesOf = (patterns: string[]) => patterns.filter(p => !p.startsWith('!'));
const overlapsBetween = (a: string[], b: string[]): boolean => {
  const candidates = [...positivesOf(a), ...positivesOf(b)].map(exampleOf);
  for (const p of positivesOf(a)) {
    for (const q of positivesOf(b)) {
      const w = witnessOf(p, q);
      if (w !== null) candidates.push(w);
    }
  }
  return candidates.some(t => matches(a, t) && matches(b, t));
};

// Pairs that answer to the same tag on purpose. Add one only when both workflows must start on the same tag.
const INTENTIONAL_OVERLAPS: string[] = [];

const overlaps = () => {
  const found: string[] = [];
  for (let i = 0; i < files.length; i++) {
    for (let j = i + 1; j < files.length; j++) {
      if (overlapsBetween(tagsOf(files[i]), tagsOf(files[j]))) found.push(`${files[i]} + ${files[j]}`);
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

  it('finds a shared tag even when it is spliced across the two patterns', () => {
    // `histdry-ci` answers to both patterns, but neither pattern's own example (`x-ci`, `histdry-x`) does,
    // so seeding one example per pattern missed this pair completely.
    expect(overlapsBetween(['*-ci'], ['histdry-*'])).toBe(true);
    expect(overlapsBetween(['**-ci'], ['histdry/*'])).toBe(true);
    expect(overlapsBetween(['histdry/**'], ['histdry/civ-536-*'])).toBe(true);
  });

  it('stays quiet when no tag can answer to both patterns', () => {
    expect(overlapsBetween(['dryrun/**'], ['histdry/civ-536-*'])).toBe(false);
    expect(overlapsBetween(['histdry/civ-1850-*'], ['histdry/civ-1862-*'])).toBe(false);
    // A single `*` cannot cross `/`, so `*-ci` can never answer to a `histdry/` tag.
    expect(overlapsBetween(['*-ci'], ['histdry/*'])).toBe(false);
    // An exclusion can leave nothing in common.
    expect(overlapsBetween(['histdry/**', '!histdry/civ-536-*'], ['histdry/civ-536-*'])).toBe(false);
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
