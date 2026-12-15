/**
 * CIV-5875 (Atlas-Internal#1845): Spokane's downtown Plaza is twelve stops named "Plaza Bay 2" to "Plaza Bay 13" with no
 * parent station, so stop_frequency "Plaza" asked which bay was meant (Lilac Plaza listed first). Typed as the bays'
 * shared name, the bays are read together as one station; anything else is unchanged.
 */
import { describe, expect, it } from 'vitest';
import { bayGroupNamed } from './atlasData/stopsNear';
import type { McpStop } from '../shared/mcpStore';

const stop = (name: string, lat: number, lon: number): McpStop => ({ id: name, name, lat, lon, routeIds: [] });
// Coordinates from STA's stops.txt.
const plaza = [stop('Plaza Bay 8', 47.657608, -117.422231), stop('Plaza Bay 2', 47.657832, -117.423709), stop('Plaza Bay 13', 47.657278, -117.423268)];
const lilac = stop('Wiscomb @ Wedgewood (Lilac Plaza)', 47.720863, -117.40347);
const seeds = [lilac, ...plaza];
const names = seeds.map(s => s.name);

describe('numbered bays typed by their shared name read as one station (CIV-5875)', () => {
  it('reads the Plaza bays together and lists Lilac Plaza beside them', () => {
    const got = bayGroupNamed(seeds, names, 'Plaza');
    expect(got?.name).toBe('Plaza');
    expect(got?.at.map(s => s.name).sort()).toEqual(['Plaza Bay 13', 'Plaza Bay 2', 'Plaza Bay 8']);
    expect(got?.names).not.toContain(lilac.name);
    expect(bayGroupNamed(seeds, names, 'plaza')?.name).toBe('Plaza');
  });

  it('leaves a name that is not the bays\' shared name, a single bay, and bays far apart alone', () => {
    expect(bayGroupNamed(seeds, names, 'Lilac Plaza')).toBeNull();
    expect(bayGroupNamed([lilac, plaza[0]], [lilac.name, plaza[0].name], 'Plaza')).toBeNull();
    const far = [plaza[0], stop('Plaza Bay 9', 47.70, -117.42)];
    expect(bayGroupNamed(far, far.map(s => s.name), 'Plaza')).toBeNull();
  });
});
