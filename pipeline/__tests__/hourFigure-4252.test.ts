import { describe, expect, it } from 'vitest';
import { computeHourFigures } from '../headway-utils';

// CIV-4252 (Atlas-Internal#1373; Ryan, 2026-12-06, picked 1): "An hour's figure is the middle gap between that hour's
// departures, or its average gap if that is longer. Departures in the same minute count as one." Every hour figure reads
// it (CIV-4878: the map's headwayByHour too; computeHourHeadways, the older middle-gap reader, is gone).

// TTC 504 westbound at King St East at Church St West Side (12538), Saturday, 10 PM-3 AM (GTFS, 2026-12-08): the 504
// streetcar and the 504C replacement bus run a minute apart, each every 10 min, so the gaps go 1, 9, 1, 9.
const TTC_504_WB_SAT = [
  1320, 1324, 1330, 1334, 1340, 1344, 1350, 1354, 1357, 1364, 1367, 1374, 1377, 1385, 1386, 1395, 1396, 1405, 1406, 1415,
  1416, 1425, 1426, 1435, 1436, 1445, 1446, 1455, 1456, 1465, 1466, 1475, 1476, 1485, 1486, 1495, 1496, 1505, 1506, 1515,
  1516, 1525, 1526, 1535, 1536, 1545, 1546, 1555, 1556, 1565, 1566, 1575, 1576, 1586, 1596,
];

describe('the hour-by-hour figure (CIV-4252)', () => {
  it('reads TTC 504 westbound late Saturday as every 5, not every 1', () => {
    const after = computeHourFigures(TTC_504_WB_SAT, [23, 24, 25]);
    expect([after[23], after[24], after[25]]).toEqual([5, 5, 5]);
  });

  it('keeps the middle gap where it is the longer one, and counts departures in the same minute once', () => {
    // Even every 10: middle and average agree.
    expect(computeHourFigures([600, 610, 620, 630, 640, 650, 660], [10])[10]).toBe(10);
    // A bunch then a long wait: gaps 2, 2, 2, 30; middle 2, average 9 -> 9.
    expect(computeHourFigures([600, 602, 604, 606, 636], [10])[10]).toBe(9);
    // A doubled departure in the same minute is one departure: 600, 600, 615, 630, 645 reads every 15.
    expect(computeHourFigures([600, 600, 615, 630, 645], [10])[10]).toBe(15);
  });

  it('leaves an hour with no departure of its own empty, as before', () => {
    expect(computeHourFigures([600, 615, 630, 730, 745], [11])[11]).toBeNull();
  });
});
