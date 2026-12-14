/**
 * CIV-5420 (Transit-Atlas/Atlas-Internal#1626, the rest): transfer_waits reads one station's street stops and platforms
 * (TTC 504 to Line 1 at King Station) and a change to another agency's route (to_agency: Line 2 to MiWay 26 at Kipling).
 * The waits are whole minutes, and a headsign naming a station matches the row destination without "Station".
 */
import { describe, expect, it } from 'vitest';
import { byDirection, waitsByPeriod } from './transferTools';
import { TOOLS } from './toolDefs';

describe('transfer_waits at one station and across agencies (CIV-5420)', () => {
  it('reads a headsign "towards Dundas West Station" as the row destination "Dundas West"', () => {
    const dirs = new Map([['dundas west', { dir: '1', name: 'Dundas West' }], ['roncesvalles', { dir: '1', name: 'Roncesvalles' }], ['broadview', { dir: '0', name: 'Broadview' }]]);
    const g = byDirection([{ headsign: 'West - 504 King towards Dundas West Station' }, { headsign: 'West - 504C King Replacement Bus towards Roncesvalles' }, { headsign: 'East - 504 King towards Broadview Station' }], dirs);
    expect([...g.values()].map(x => x.label)).toEqual(['to Dundas West, Roncesvalles', 'to Broadview']);
  });
  it('gives waits in whole minutes', () => {
    const [row] = waitsByPeriod([{ arrive: 7 * 60, wait: 1.35 }, { arrive: 7 * 60 + 5, wait: 4.15 }]);
    expect([row.shortestWait, row.longestWait]).toEqual([1, 4]);
  });
  it('takes to_agency for a change to another agency\'s route', () => {
    const def = TOOLS.find(t => t.name === 'transfer_waits')!;
    expect(Object.keys((def.inputSchema as { properties: object }).properties)).toContain('to_agency');
  });
});
