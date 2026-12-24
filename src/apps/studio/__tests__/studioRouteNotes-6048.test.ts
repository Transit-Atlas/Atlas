// CIV-6048: Studio's Live route card shows the shared card's notes and their Learn more, as main Live's does: the card draws them
// only where it is given onInfoOpen, so each step that hands it down is checked.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(import.meta.dirname, '../../..', p), 'utf8');

it("both Live pages give the shared route card App's About panel", () => {
  expect(read('apps/live/LiveVehicles.tsx')).toMatch(/<LiveRouteCardView[\s\S]*?onInfoOpen=\{onInfoOpen\}/);
  expect(read('apps/studio/RouteRightNow.tsx')).toMatch(/useStudioInfo\(\)[\s\S]*<LiveRouteCardView[\s\S]*?onInfoOpen=\{onInfoOpen\}/);
  expect(read('apps/studio/Studio.tsx')).toContain('<StudioInfoProvider value={onInfoOpen}>');
  expect(read('App.tsx')).toMatch(/<Studio [^\n]*onInfoOpen=\{openInfo\}/);
});
