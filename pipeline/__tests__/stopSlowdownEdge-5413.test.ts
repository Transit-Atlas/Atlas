import { describe, expect, it } from 'vitest';
import { stopPeriodEdges } from '../stopDeparturesToward';
import { ownEdgesAtStop } from '../stretchPeriods';
import { rowOwnEdgeTextAtStop } from '../../shared/stopEdgeWords';
import { periodEdgeText } from '../../shared/periodEdgeWords';
import type { ShapeProperties } from '../../shared/cardTypes';

// CIV-5413 (Atlas-Internal#1647): OC Transpo 19 at Hurdman, weekday Evening, read a bare "every 31 min" while the route card reads
// "every 31 min until 8:54 PM, then every 60 min": a slowdown's time is the measuring stop's clock, so the stop card dropped the
// words, and the stop-edges file kept no slowdown of the stop's own. It now keeps one, read from the stop's own trips.
const at = (h: number, m: number) => h * 60 + m;
// The measuring stop: every 31 to 8:54 PM, then every 60 to the end of the evening. Hurdman: the same trips 6 minutes later.
const measuring = [at(19, 0), at(19, 31), at(20, 2), at(20, 33), at(20, 54), at(21, 54), at(22, 54)];
const hurdman = measuring.map(t => t + 6);

describe('a stop keeps its own slowdown (CIV-5413)', () => {
  const edges = ownEdgesAtStop(measuring);
  const out = stopPeriodEdges(new Map([['M', measuring], ['H', hurdman]]), 'M', edges, ['M', 'H']);

  it('the stop-edges file has the stop\'s own slowdown, at its own time', () => {
    expect(edges.evening?.then).toBeTypeOf('number');
    const own = out?.H?.ownEdge?.evening;
    expect(own?.then).toBeTypeOf('number');
    // Read from Hurdman's own trips: its until is one of its own departures, never the measuring stop's clock time.
    expect(hurdman).toContain(own!.until);
    expect(measuring).not.toContain(own!.until);
  });

  it('the stop card words it with the stop\'s time', () => {
    const shown = periodEdgeText(edges.evening!);
    const row = { rowMeasuringStopEdge: edges, stopPeriodEdges: out } as unknown as ShapeProperties;
    expect(rowOwnEdgeTextAtStop(row, 'evening', 'H', shown)).toBe(periodEdgeText(out!.H.ownEdge!.evening!));
    expect(rowOwnEdgeTextAtStop(row, 'evening', 'H', shown)).not.toBe(shown);
  });

  it('a plain early end with trips at the measuring stop writes no own edge (CIV-4437 unchanged)', () => {
    const plain = [at(19, 0), at(19, 30), at(20, 0), at(20, 30), at(21, 0)];
    const e = ownEdgesAtStop(plain);
    const o = stopPeriodEdges(new Map([['M', plain], ['H', plain.map(t => t + 6)]]), 'M', e, ['M', 'H']);
    expect(o?.H?.ownEdge?.evening).toBeUndefined();
  });
});
