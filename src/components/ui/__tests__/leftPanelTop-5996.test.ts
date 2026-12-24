import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SIDEBAR_CARD, SIDEBAR_CARD_TOP, sidebarCardFrame } from '../../../styles';

// CIV-5996 (Ryan, on Live's list: "why does this panel start lower down than the others"): Live had its own copy of the left panel's
// place, 12px lower. Every left panel takes the one shared place (SIDEBAR_CARD, SIDEBAR_CARD_SLOT, or Panel's `sidebar`).
const SRC = resolve(__dirname, '../../..');
const files = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const path = join(dir, name);
  if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
  return /\.tsx?$/.test(name) ? [path] : [];
});

describe('every left panel starts at one height (CIV-5996)', () => {
  it('the shared frames use the one top', () => {
    expect(SIDEBAR_CARD).toContain(SIDEBAR_CARD_TOP);
    expect(sidebarCardFrame(true)).toContain(SIDEBAR_CARD_TOP);
  });
  it("Live's list takes the shared place", () => {
    const live = readFileSync(join(SRC, 'apps/live/LiveVehicles.tsx'), 'utf8');
    expect(live).toMatch(/\$\{SIDEBAR_CARD\} \$\{SIDEBAR_PANEL_WIDTH\} \$\{SIDEBAR_CARD_MAX_H\}/);
  });
  it('nothing else sets its own top beside the left panels\' edge', () => {
    const own = files(SRC).filter(f => readFileSync(f, 'utf8').split('\n').some(line =>
      /(SIDEBAR_LEFT_EDGE|left-\[var\(--sidebar-left\)\])/.test(line) && /(^|[\s`'":])top-(\[|\d)/.test(line)));
    expect(own.map(f => relative(SRC, f))).toEqual([]);
  });
});
