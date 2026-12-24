import { describe, expect, it } from 'vitest';
import { dirsOf } from '../figures';
import type { LiveV3 } from '../../../../../../shared/liveDashboard';

// A route with directions 0 and 1 only, as TTC 504's file reads: dirsOf reads only directionLabels.
const v3 = { directionLabels: { '0': 'East', '1': 'West' } } as unknown as LiveV3;

describe('dirsOf with a direction the route does not have', () => {
  it('shows every direction instead of none for a bogus dir from a link (dir=7)', () => {
    expect(dirsOf(v3, 7)).toEqual([0, 1]);
  });
  it('still narrows to a real direction, and to both with no pick', () => {
    expect(dirsOf(v3, 1)).toEqual([1]);
    expect(dirsOf(v3, null)).toEqual([0, 1]);
  });
});
