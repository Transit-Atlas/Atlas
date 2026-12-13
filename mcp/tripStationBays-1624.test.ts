import { describe, expect, it } from 'vitest';
import { named } from './tripData';
import type { McpStop } from '../shared/mcpStore';

// #1624 (CIV-5427): trip_time from "Lawrence West Station" read only the stop of that exact name (the 52's 2 early trips),
// not "Lawrence West Station at Bus Bay 5" (74 trips). A station's bays named for it, close by, are read with it.
const stop = (id: string, name: string, lat = 43.715, lon = -79.444): McpStop => ({ id, name, lat, lon, routeIds: [] });

describe('a station name reads its bays (#1624)', () => {
  const ttc = [
    stop('1', 'Lawrence West Station'),
    stop('2', 'Lawrence West Station at Bus Bay 5', 43.7152),
    stop('3', 'Lawrence West Station - Southbound Platform', 43.7151),
    stop('4', 'Lawrence West Station at Bus Bay 5', 43.80), // a namesake about 9 km away
    stop('5', 'Lawrence Ave West at Dufferin St'),
  ];
  it('the exact station stop plus its bays and platforms nearby', () => {
    expect(named(ttc, 'Lawrence West Station').map(s => s.id)).toEqual(['1', '2', '3']);
  });
  it('a bay named exactly is that bay alone', () => {
    expect(named(ttc, 'Lawrence West Station at Bus Bay 5').map(s => s.id)).toEqual(['2', '4']);
  });
  it('a name that is not a station keeps only the exact stop (#2241)', () => {
    const cta = [stop('1', "O'Hare"), stop('2', "O'Hare Terminal 5")];
    expect(named(cta, "O'Hare").map(s => s.id)).toEqual(['1']);
  });
});
