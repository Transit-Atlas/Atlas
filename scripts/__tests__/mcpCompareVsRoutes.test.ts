import { describe, expect, it } from 'vitest';
import { vsRouteLists } from '../../mcp/compareVs';

// #1409 (CIV-4538): Brampton midday at every 15 min, weekday 501, 30 and 502 against Sunday 7 and 502. An assistant said 2 of
// the 3 weekday routes stay on Sunday from the counts; only 502 does.
describe('compare_agencies vs route lists (CIV-4538)', () => {
  const weekday = [{ route: '501', mode: 'bus', longName: 'Zum Queen' }, { route: '30', mode: 'bus', longName: 'Airport Road' }, { route: '502', mode: 'bus', longName: 'Zum Main' }];
  const sunday = [{ route: '7', mode: 'bus', longName: 'Kennedy' }, { route: '502', mode: 'bus', longName: 'Zum Main' }];
  const name = (r: { route: string; longName?: string | null }) => `${r.route} ${r.longName}`;
  it('keeps only 502, drops 501 and 30, adds 7', () => {
    expect(vsRouteLists(weekday, sunday, name)).toEqual({ routesKept: ['502 Zum Main'], routesDropped: ['501 Zum Queen', '30 Airport Road'], routesAdded: ['7 Kennedy'] });
  });
  it('treats the same short name in another mode as another route', () => {
    expect(vsRouteLists([{ route: '1', mode: 'bus' }], [{ route: '1', mode: 'subway' }], r => r.route)).toEqual({ routesKept: [], routesDropped: ['1'], routesAdded: ['1'] });
  });
});
