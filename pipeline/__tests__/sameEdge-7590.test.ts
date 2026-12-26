import { describe, expect, it } from 'vitest';
import { stopPeriodEdges } from '../stopDeparturesToward';
import { ownEdgesAtStop } from '../stretchPeriods';
import { rowOwnEdgeTextAtStop } from '../../shared/stopEdgeWords';
import { periodEdgeText } from '../../shared/effectiveHeadway';
import type { ShapeProperties } from '../../shared/cardTypes';

// CIV-7590: a stop whose from / until words match its measuring stop's is marked, so the card can tell "the same" from "not known"
// and doesn't show a bare wait for a whole part of the day (Oakville 11 at stop 342, weekday Evening, last bus 9:23 PM).
const at = (h: number, m: number) => h * 60 + m;
const REF = 'ref';
const evening = [at(19, 23), at(20, 23), at(21, 23)];
/** One row's saved hours, and what the card says at `stop` where its row reads the measuring stop's words. */
function read(here: number[], ref = evening) {
  const measuring = ownEdgesAtStop(ref);
  const saved = stopPeriodEdges(new Map([[REF, ref], ['here', here]]), REF, measuring, [REF, 'here', 'noBuses']);
  const row = { rowMeasuringStopEdge: measuring, stopPeriodEdges: saved ?? undefined } as unknown as ShapeProperties;
  const shown = periodEdgeText(measuring.evening!);
  return { measuring, saved, text: (stop: string) => rowOwnEdgeTextAtStop(row, 'evening', stop, shown) };
}

describe('a stop with the measuring stop\'s own times (CIV-7590)', () => {
  it('is marked, and keeps "until 9:23 PM"', () => {
    const { measuring, saved, text } = read([...evening]);
    expect(measuring.evening).toEqual({ until: at(21, 23), every: 60 });
    expect(saved).toEqual({ here: { same: ['evening'] } });
    expect(text('here')).toBe(periodEdgeText({ until: at(21, 23), every: 60 }));
  });

  it('is not marked where its last bus is one minute later: it saves and shows its own', () => {
    const { saved, text } = read(evening.map(t => t + 1));
    expect(saved?.here).toEqual({ evening: [at(19, 24), at(21, 24), 3] });
    expect(text('here')).toBe(periodEdgeText({ until: at(21, 24), every: 60 }));
  });

  it('is not marked where the same trip names another hour: 9:58 PM at one stop, 10:05 PM at the next', () => {
    const { saved, text } = read([at(19, 5), at(20, 5), at(21, 5), at(22, 5)], [at(19, 0), at(19, 58), at(20, 58), at(21, 58)]);
    expect(saved?.here.same).toBeUndefined();
    expect(saved?.here.evening).toEqual([at(19, 5), at(22, 5), 4]);
    expect(text('here')).not.toContain('9:58');
  });

  it('is not marked where only the wait differs: it saves its own times', () => {
    const { saved } = read([at(19, 3), at(20, 3), at(21, 23)]);
    expect(saved?.here.same).toBeUndefined();
    expect(saved?.here.evening).toEqual([at(19, 3), at(21, 23), 3]);
  });

  it('a stop the row has no buses at is never marked, and keeps only the number', () => {
    const { saved, text } = read([...evening]);
    expect(saved?.noBuses).toBeUndefined();
    expect(text('noBuses')).toBeUndefined();
  });
});
