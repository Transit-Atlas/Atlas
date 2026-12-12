import { describe, expect, it, vi } from 'vitest';

// CIV-3847 (#2120): the tier the filter keeps a route at comes from the shared reading; stub it so each case sets it.
const kept = vi.hoisted(() => ({ value: null as number | null }));
vi.mock('../../shared/routeHeadwayFilter', async (orig) => ({
  ...(await orig<typeof import('../../shared/routeHeadwayFilter')>()),
  readingKeptAt: () => kept.value,
}));

import { periodForAnswer } from '../../mcp/atlasData';
import type { PeriodFigure } from '../../shared/mcpStore';

const figure = (over: Partial<PeriodFigure>): PeriodFigure =>
  ({ period: 'AM peak', hours: '6–9 AM', waitMinutes: null, shown: 'Irregular', filter: { wait: 60 }, ...over }) as unknown as PeriodFigure;

describe('route_frequency warns when the filter keeps a route the figures give no wait (CIV-3847)', () => {
  it('kept at 60 with no wait and "Irregular" shown: a warning names both (Wichita 13 Saturday AM peak)', () => {
    kept.value = 60;
    const out = periodForAnswer(figure({}));
    expect(out.filter).toEqual({ wait: 60, keptAt: 60 });
    expect(out.warning).toMatch(/≤60 min/);
    expect(out.warning).toMatch(/Irregular/);
  });

  it('no warning when the filter keeps it at no tier, or the route has its own wait', () => {
    kept.value = null;
    expect(periodForAnswer(figure({})).warning).toBeUndefined();
    kept.value = 30;
    expect(periodForAnswer(figure({ waitMinutes: 30, shown: 'every 30 min' })).warning).toBeUndefined();
  });

  it('an existing warning stays as it is', () => {
    kept.value = 60;
    expect(periodForAnswer(figure({ warning: 'first' } as Partial<PeriodFigure>)).warning).toBe('first');
  });
});
