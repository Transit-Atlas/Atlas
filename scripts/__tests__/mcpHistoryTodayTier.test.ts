import { describe, expect, it, vi } from 'vitest';
import type { PeriodFigure } from '../../shared/mcpStore';

// The filter reading is the map's own; here only the tier it keeps the route at matters.
vi.mock('../../mcp/atlasData/figures', async importOriginal => ({
  ...(await importOriginal<object>()),
  periodForAnswer: (f: PeriodFigure & { keptAt?: number }) => ({ ...(f.keptAt != null ? { filter: { wait: f.waitMinutes, keptAt: f.keptAt } } : {}) }),
}));

describe("route_history's row for today's schedule (#2331)", () => {
  const cell = async (f: Partial<PeriodFigure> & { keptAt?: number }) => (await import('../../mcp/atlasData/history')).todayHistoryCell(f as PeriodFigure);

  it("names the map filter's tier where it is slower than the wait's own (Kingston 12 PM peak: every 30, kept at ≤60)", async () => {
    expect(await cell({ waitMinutes: 30, keptAt: 60 })).toBe("every 30 min (the map's frequency filter keeps it at ≤60 min)");
  });

  it('gives the wait alone where the filter keeps it at its own tier, or there is no reading', async () => {
    expect(await cell({ waitMinutes: 31, keptAt: 60 })).toBe('every 31 min');
    expect(await cell({ waitMinutes: 12 })).toBe('every 12 min');
  });

  it('says no service, and leaves out a part of the day with no figure', async () => {
    expect(await cell({ waitMinutes: null, shown: 'no service' } as never)).toBe('no service');
    expect(await cell({ waitMinutes: null, shown: 'Irregular' } as never)).toBeNull();
  });
});
