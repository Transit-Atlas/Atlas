import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAP_PILL_HEIGHT } from '../styles';

// CIV-4910 (Ryan: "i said to make this the same height as the othe rpills here so why is it not"): the map key's colour bar
// and the bottom map pills (About Atlas, What's New, Feedback, the OpenStreetMap credit) take their height from one value.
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

  it('the key bar uses MAP_PILL_HEIGHT and no typed height', () => {
    const src = read('../components/Interval/PersistentMapLegend.tsx');
    const bar = src.split('\n').find(l => l.includes('grid flex-none overflow-hidden rounded-full'));
    expect(bar).toBeDefined();
    expect(bar).toContain('${MAP_PILL_HEIGHT}');
    expect(bar).not.toMatch(/\bh-(\d|\[)/);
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
