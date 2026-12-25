import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-6439 (CIV-6048 parity, Ryan: "i thought we were basically merging this card to look like the normal live card"): with a
// route open, Studio's other routes are main Live's faint colour lines (their live gaps, under the shared fade) in every view,
// never grey; outside Frequency the open route's own line takes no gap colour, as it reads its measure.
const live = readFileSync(join(__dirname, '..', 'Live.tsx'), 'utf8');

describe("Studio Live's other routes fade as main Live's (CIV-6439)", () => {
  it('reads the gaps whatever the view, and hands them to the lines whenever a route is open', () => {
    expect(live).toContain('useLiveGapsNow(slug, true)');
    expect(live).toContain('if (!frequencyOn && !route) return null;');
  });
  it("outside Frequency the open route's own line is left out", () => {
    expect(live).toMatch(/if \(!frequencyOn\) \{ const \{ \[openKey\]: _open, \.\.\.others \} = all\.routes;/);
  });
});
