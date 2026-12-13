// #1619 (Ryan, 2026-12-12: "There are still 2 lists for each direction here"): Live's route card lists each direction
// once. A group of vehicles goes either under its direction's figures block or in the list after, never both, and a
// label never says "to" twice.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DIRECTION_UNCLEAR, splitGroupsByDirection } from '../../../../shared/liveGrouping';
import { liveDirectionLabel, towardHeadsignLabel } from '../../../../shared/cleanHeadsign';

const v = (directionId: number | null) => ({ directionId });

describe('splitGroupsByDirection (#1619)', () => {
  const groups: [string, { directionId: number | null }[]][] = [
    ['Appleby GO', [v(0), v(0), v(0)]],
    ['Hamilton', [v(1), v(1)]],
    ['Mixed', [v(0), v(1)]],
    [DIRECTION_UNCLEAR, [v(0)]],
  ];
  it('puts each group in exactly one place', () => {
    const { byDirection, rest } = splitGroupsByDirection(groups, new Set([0, 1]));
    const keys = [...[...byDirection.values()].flat(), ...rest].map(([k]) => k);
    expect(keys.sort()).toEqual(groups.map(([k]) => k).sort());
    expect(byDirection.get(0)?.map(([k]) => k)).toEqual(['Appleby GO']);
    expect(byDirection.get(1)?.map(([k]) => k)).toEqual(['Hamilton']);
    expect(rest.map(([k]) => k)).toEqual(['Mixed', DIRECTION_UNCLEAR]);
  });
  it('leaves everything in the list when no direction has a block', () => {
    expect(splitGroupsByDirection(groups, new Set()).rest).toHaveLength(4);
  });
});

describe('direction labels say "to" once (#1619)', () => {
  it('keeps "East to Appleby GO" and fixes stored labels', () => {
    expect(towardHeadsignLabel('East to Appleby GO')).toBe('East to Appleby GO');
    expect(towardHeadsignLabel('Appleby GO')).toBe('To Appleby GO');
    expect(liveDirectionLabel('To East to Appleby GO')).toBe('East to Appleby GO');
    expect(liveDirectionLabel('To Eastgate')).toBe('To Eastgate');
  });
});

describe('Live card source (#1619)', () => {
  const src = readFileSync(resolve(__dirname, '..', 'LiveVehicles.tsx'), 'utf8');
  it('the list after the card shows only groups no direction block took', () => {
    expect(src).toMatch(/const unclaimed = split\.rest;/);
    expect(src).toMatch(/directionFooter=\{grouped \? id => split\.byDirection\.get\(id\)/);
    expect(src.match(/unclaimed\.map\(/g)).toHaveLength(1);
  });
});
