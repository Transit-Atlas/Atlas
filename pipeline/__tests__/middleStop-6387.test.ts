import { describe, expect, it } from 'vitest';
import { middleStop } from '../stretchDirections.js';

// CIV-6060 (#1873): TTC 133 southbound read at 11597, the one stop the version without Centenary Hospital skips.
// CIV-6387: the skip test reads each trip's own stop order, so loops and out-of-order stops don't count as skipping.
describe('middleStop (CIV-6060, CIV-6387)', () => {
  const stops = ['a', 'b', '1379', '11597', '7700', 'f', 'g'];
  const viaHospital = [...stops];
  const direct = stops.filter(s => s !== '11597');

  it('never reads at a stop some trips pass by while another stop is left', () => {
    const trips = [viaHospital, viaHospital, viaHospital, direct];
    expect(middleStop(stops, trips)).not.toBe('11597');
    expect(['1379', '7700']).toContain(middleStop(stops, trips));
  });

  it('still reads at the middle stop when every trip serves it', () => {
    expect(middleStop(stops, [viaHospital, viaHospital])).toBe('11597');
  });

  it('a short trip that ends before the stop does not count as passing it by', () => {
    expect(middleStop(stops, [viaHospital, viaHospital, ['a', 'b', '1379']])).toBe('11597');
  });

  it('a loop that serves the stops either side on different legs does not pass the stop by', () => {
    // Out a, b, 1379, then a loop elsewhere, back by 7700, f, g: 1379 and 7700 are never next to each other.
    const loop = ['a', 'b', '1379', 'x1', 'x2', 'x3', '7700', 'f', 'g'];
    expect(middleStop(stops, [viaHospital, viaHospital, loop])).toBe('11597');
  });

  it('a trip that serves the stops either side in the other order does not pass the stop by', () => {
    const reversed = ['g', 'f', '7700', '1379', 'b', 'a'];
    expect(middleStop(stops, [viaHospital, viaHospital, reversed])).toBe('11597');
  });

  it('never moves to a stop that drops a trip the skipped stop had (CCTA 86 lost its AM figure)', () => {
    // 2 AM trips serve 11597 but not 'pm' (and skip 1379); 2 PM trips serve both; 3 PM trips skip 11597 and serve 'pm'.
    const line = ['a', 'b', '1379', '11597', 'pm', '7700', 'g'];
    const am = ['a', 'b', '11597', '7700', 'g'];
    const pmBoth = ['a', 'b', '1379', '11597', 'pm', '7700', 'g'];
    const pmSkip = ['a', 'b', '1379', 'pm', '7700', 'g'];
    const at = middleStop(line, [am, am, pmBoth, pmBoth, pmSkip, pmSkip, pmSkip]);
    expect(at).toBe('b');
  });

  it('falls back to the majority stops when every one is passed by', () => {
    const odd = ['a', '1379', '7700', 'g'];
    const even = ['a', 'b', '11597', 'f', 'g'];
    expect(stops).toContain(middleStop(stops, [odd, even, viaHospital]));
  });
});
