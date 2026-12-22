import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-6422 (CIV-6048, Ryan picked 1): Studio Live's route card top matches main Live's, "← Back to Live" with the agency
// line under it, from the one shared back label; RouteCardTitle names the agency whenever the back link doesn't.
const read = (p: string) => readFileSync(join(__dirname, '../../..', p), 'utf8');

describe("Studio Live's route card top is main Live's (CIV-6422)", () => {
  it('both pages go back to Live by the shared label', () => {
    expect(read('apps/live/LiveVehicles.tsx')).toContain('back={{ to: LIVE_TAB_LABEL,');
    expect(read('apps/studio/Live.tsx')).toContain('back: { to: LIVE_TAB_LABEL, onClick: m.backToNetwork }');
  });
  it('a back link that does not name the agency keeps the agency line', () => {
    expect(read('components/RouteCardTitle.tsx')).toContain('eyebrow={back && !plainOther ? null : displayAgency}');
  });
});
