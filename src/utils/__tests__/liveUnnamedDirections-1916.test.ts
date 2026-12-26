import { describe, expect, it } from 'vitest';
import { liveCardDirections, liveCardRowKeys } from '../../../shared/liveScheduledHeadway';
import { cardRowKey, directionSectionGroups, groupVehiclesByDirection, mergeIntoCardRows } from '../../../shared/liveGrouping';
import type { LiveVehicle } from '../../context/LiveVehiclesMapOverlay';

// Atlas-Internal#1916: MiWay's schedule and feed name no destinations. The card draws a row each under Westbound and
// Eastbound (CIV-7056). Shapes as the cards built them on December 16, 2026.
const row = (directionId: number, headsign: string | null = null) => ({ feature: { directionId, headsign } });
const model = (groups: { dirId: number; rows: unknown[] }[], unnamedRows = false) => ({ unnamedRows, groups: groups.map(g => ({ spanRows: [], ...g })) }) as never;
const bus = (id: string, directionId: number) => ({ id, directionId, headsign: null, lastStop: { name: 'Some Stop' } }) as unknown as LiveVehicle;
const buses = [bus('a', 0), bus('b', 0), bus('c', 1)];
const place = (m: never) => {
  const rows = liveCardRowKeys(m, '103');
  const groups = mergeIntoCardRows(groupVehiclesByDirection(buses, new Map()), rows);
  const on = (directionId: number) => { const key = cardRowKey({ headsign: null, directionId }, '103', k => rows.some(r => r.key === k)); return key ? (groups.get(key) ?? []).map(v => v.id) : null; };
  const sections = directionSectionGroups(groups, new Set(rows.map(r => r.key)), new Map(), liveCardDirections(m));
  return { rows, groups, on, sections };
};

describe('buses of an agency that names no destinations (#1916)', () => {
  it("sit on their own direction's row", () => {
    const { on, sections } = place(model([{ dirId: 0, rows: [row(0)] }, { dirId: 1, rows: [row(1)] }]));
    expect(on(0)).toEqual(['a', 'b']);
    expect(on(1)).toEqual(['c']);
    expect(sections.size).toBe(0);
  });
  it("all sit on the card's one line when it stands for both directions", () => {
    const { on, groups } = place(model([{ dirId: 1, rows: [row(1)] }], true));
    expect(on(1)?.sort()).toEqual(['a', 'b', 'c']);
    expect(groups.size).toBe(1);
  });
  it("sit on their own direction's row where a card with no destinations draws both", () => {
    const { on } = place(model([{ dirId: 0, rows: [row(0)] }, { dirId: 1, rows: [row(1)] }], true));
    expect(on(0)).toEqual(['a', 'b']);
    expect(on(1)).toEqual(['c']);
  });
  it("a direction the card doesn't draw keeps its buses for the list after the card, never in a section nobody draws", () => {
    const { on, groups, sections } = place(model([{ dirId: 1, rows: [row(1)] }]));
    expect(on(1)).toEqual(['c']);
    expect(sections.size).toBe(0);
    expect([...groups.keys()].sort()).toEqual(['Direction 1', 'Direction 2']);
  });
  it('two unnamed rows in one direction carry none, so no bus is counted twice; a named row is matched by its name', () => {
    const two = place(model([{ dirId: 0, rows: [row(0), row(0)] }]));
    expect(two.on(0)).toBeNull();
    expect(cardRowKey({ headsign: 'Finch', directionId: 0 }, '1', () => true)).toBe('Finch');
  });
});
