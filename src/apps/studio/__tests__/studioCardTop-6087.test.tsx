import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

// CIV-6087 (Ryan, 2026-12-15, with screenshots of the TTC's Studio cards: "why does the top of these cards differ so much"): the item's
// spec: "Fleet, Schedules and any other Studio page that opens on an agency use that same shared card top: name, routes and Agency
// details, mode pills, report flag. Not a copy." The pills come from one hook (useAgencyModePills), drawn by ModeFilterPillRow.
const src = (p: string) => readFileSync(p, 'utf8');

describe('every Studio agency page top shows the shared mode pills (CIV-6087)', () => {
  const hook = 'src/components/Interval/agencyCard/useAgencyModePills.ts';
  it('the pills are built in one hook, by the main map card\'s own builder, used by the agency card and the page top', () => {
    expect(src(hook)).toMatch(/buildAgencyRouteFilters\(/);
    expect(src('src/components/Interval/AgencyCard.tsx')).toMatch(/useAgencyModePills\(/);
    expect(src('src/components/Interval/agencyCard/AgencyCardHeader.tsx')).toMatch(/useAgencyModePills\(/);
  });
  it('no second copy of the pill-building outside the hook', () => {
    for (const f of ['src/components/Interval/AgencyCard.tsx', 'src/components/Interval/agencyCard/AgencyCardHeader.tsx', 'src/apps/studio/Fleet.tsx', 'src/apps/studio/LiveVehiclesOnly.tsx'])
      expect(src(f), f).not.toMatch(/\bbuildAgencyRouteFilters\(/);
  });
  it('AgencyPageHeader draws the shared pill row', () => {
    const header = src('src/components/Interval/agencyCard/AgencyCardHeader.tsx');
    expect(header).toMatch(/<ModeFilterPillRow filters=\{routeFilters\}/);
  });
  it('every Studio page that opens on an agency draws that header and keeps what it shows to the picked mode', () => {
    for (const f of ['src/apps/studio/Fleet.tsx', 'src/apps/studio/LiveVehiclesOnly.tsx']) {
      const page = src(f);
      expect(page, f).toMatch(/<AgencyPageHeader agency=\{agencyEntry\}[^>]*onModeRoutes=\{setModeRoutes\}/);
      expect(page, f).toMatch(/modeRoutes/);
    }
    const fleet = src('src/apps/studio/Fleet.tsx');
    // Fleet's map lines and Schedules' list both read the picked mode's routes.
    expect(fleet).toMatch(/modeRoutes\.has\(l\.route/);
    expect(fleet).toMatch(/only=\{modeRoutes\}/);
  });
});
