import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildHeaderSummary } from '../components/Interval/AgencyCard';

// CIV-3239: counts carry a comma every three digits (TEXT.md, Numbers: countText). These places printed the raw number.
const FILES = [
  'src/apps/Interval.tsx',
  'src/apps/intervalView/MapFooterRow.tsx',
  'src/apps/intervalView/SelectionCards.tsx',
  'src/apps/intervalView/HeaderControls.tsx',
  'src/components/Interval/AgencyCard.tsx',
  'src/components/Interval/agencyCard/agencyRoutes.ts',
  'src/components/Interval/agencyCard/onDemandHours.tsx',
  'src/components/Interval/agencyCard/OnDemandServiceCard.tsx',
  'src/components/Interval/agencyCard/RouteListSection.tsx',
  'src/components/Interval/CompareControl.tsx',
  'src/components/Interval/SearchResultsList.tsx',
  'src/components/research/BustangCardSections.tsx',
];

describe('thousands commas (CIV-3239)', () => {
  it('the map pills print counts through countText', () => {
    expect(readFileSync('src/apps/intervalView/MapFooterRow.tsx', 'utf8')).not.toMatch(/MAP_BADGE_COUNT\}>\{(?!countText\()/);
  });
  it('no raw "{n} {plural(n, …)}" count beside its word', () => {
    for (const f of FILES) expect(readFileSync(f, 'utf8'), f).not.toMatch(/\$?\{([\w.!]+)\} \{?plural\(\1\b/);
  });
  it('the agency card header has the comma', () => {
    expect(buildHeaderSummary(Array.from({ length: 1234 }) as never)).toBe('1,234 routes');
  });
});
