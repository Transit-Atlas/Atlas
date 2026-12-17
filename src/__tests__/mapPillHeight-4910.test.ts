import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAP_KEY_PILL, MAP_KEY_PILL_HEADING, MAP_PILL_HEIGHT } from '../styles';

// CIV-4910 (Ryan: "i said to make this the same height as the othe rpills here so why is it not"): the map key's colour bar
// and the bottom map pills (About Atlas, What's New, Feedback, the OpenStreetMap credit) take their height from one value;
// the whole key is one such pill (MapKeyPill).
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === '__tests__' ? [] : tsxFiles(p);
    return p.endsWith('.tsx') ? [p] : [];
  });
}

describe('map key bar and bottom pills share one height (CIV-4910)', () => {
  it('the shared value is a fixed Tailwind height', () => {
    expect(MAP_PILL_HEIGHT).toMatch(/^h-(\d+|\[\d+px\])( max-sm:h-\[\d+px\])?$/);
  });

  // Ryan, 2026-12-16, the third time: "i asked for not a pill in pill format here for the colour part specifically but for them
  // to be the size of the pill". The browser check (scripts/ci/mapLegendLayout.ts) measures the same on screen.
  it('the key is one pill at MAP_PILL_HEIGHT, and its colours fill it: no height, rim or rounded ends of their own', () => {
    const src = read('../components/ui/MapKeyPill.tsx');
    expect(src.split('\n').find(l => l.includes('data-legend-pill'))).toContain('${MAP_KEY_PILL} ${MAP_PILL_HEIGHT}');
    const colours = src.split('\n').filter(l => /data-legend-(colours|step)/.test(l));
    expect(colours).toHaveLength(2);
    for (const line of colours) expect(line).not.toMatch(/rounded|border|(?<![\w-])(h|py|pt|pb|my|mt|mb|m|p)-/);
    // The pill clips the colours to its own ends, stretches them to its height, and has no padding or border to show round them.
    const pill = MAP_KEY_PILL.split(' ');
    expect(pill).toEqual(expect.arrayContaining(['items-stretch', 'overflow-hidden', 'rounded-full']));
    expect(MAP_KEY_PILL).not.toMatch(/(?<![\w-])(p[xytrbl]?-|border|gap-|bg-)/);
    expect(MAP_KEY_PILL_HEADING).toContain('border-r-0');
    expect(MAP_KEY_PILL_HEADING).not.toMatch(/rounded-(r|full)/);
  });

  it('every map draws that one pill: the main map, Live and Studio, and Night and Frequent Service', () => {
    for (const key of ['PersistentMapLegend', 'ResearchLegend']) {
      const src = read(`../components/Interval/${key}.tsx`);
      expect(src).toContain('<MapKeyPill');
      expect(src).not.toMatch(/data-legend-(pill|step)|\$\{MAP_BADGE\}/);
    }
  });

  it('About Atlas, What\'s New, Feedback and the credit pill use MAP_PILL_HEIGHT and no typed height', () => {
    const src = read('../components/Interval/MapAttribution.tsx');
    const badges = src.split('\n').filter(l => l.includes('${MAP_BADGE}'));
    expect(badges.length).toBeGreaterThanOrEqual(5);
    for (const line of badges) {
      expect(line).toContain('${MAP_PILL_HEIGHT}');
      expect(line).not.toMatch(/(?<![\w-])(max-sm:)?h-(\d|\[)/);
    }
  });

  it('no map badge anywhere types its own height', () => {
    const srcDir = new URL('..', import.meta.url).pathname;
    const offenders = tsxFiles(srcDir).filter(f => /\$\{MAP_BADGE\} (max-sm:)?h-(\d|\[)/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
