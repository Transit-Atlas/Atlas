import { describe, expect, it } from 'vitest';
import { cardIrregularFeatures, cardIrregularRouteKeys } from '../frequencySegmentFilters';
import { cardIrregularLines } from '../routeListRange';
import type { ShapeProperties } from '../cardTypes';
import spaceCoast25 from './fixtures/space-coast-25-weekday-6770.json';

// Space Coast 25, weekday (release-mxxwrg8t; per-stop fields left out). In the AM peak its one line is a tail that stops
// partway, so the card's row is a stand-in for it (#1857). The map hid the line and the "% match" count kept it (CIV-6770).
const fc = spaceCoast25 as unknown as GeoJSON.FeatureCollection;
const line = fc.features[0].properties as unknown as ShapeProperties;

describe('a line the map hides as irregular is the one the count looks up (CIV-6770)', () => {
  it("lists the feed's own line where the card's row is a stand-in for it", () => {
    const [row] = cardIrregularLines([line], 'amPeak');
    expect(row.headsign).toBe(line.headsign);
    expect(row).not.toBe(line);
    const hidden = cardIrregularFeatures({ 'space-coast': fc }, 'amPeak');
    expect([...hidden.keys()]).toEqual([line]);
    expect(hidden.has(line)).toBe(true);
    expect(cardIrregularRouteKeys(hidden)).toEqual([
      { agencySlug: 'space-coast', routeId: '25', directionId: line.directionId, headsign: line.headsign, day: 'Weekday' },
    ]);
  });
});
