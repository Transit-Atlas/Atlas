import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { Agency } from '../appView/agencyType';
import { RouteCardHeadway } from '../components/Interval/panels/RouteCardHeadway';
import type { ShapeProperties } from '../hooks/useIntervalStats';
import AgencyPage from '../pages/AgencyPage';
import { buildAgencyCatalog } from '../../shared/agencyCatalog';
import { agencyPageData, type AgencyPageSummary } from '../../shared/agencyPages';
import { mayHaveNewerFile } from '../../shared/mayHaveNewerFile';

afterEach(cleanup);

// CIV-7943: over 90 days ended. Our check has seen a newer file for Simi Valley and refused it; it has seen none for Taft.
const CONFIGS = [
  { slug: 'simi-valley', name: 'Simi Valley Transit', center: [-118.78, 34.27], timezone: 'America/Los_Angeles', lastFeedExpiry: '20250601', refusedSince: '20261214' },
  { slug: 'taft', name: 'Taft Area Transit', center: [-119.46, 35.14], timezone: 'America/Los_Angeles', lastFeedExpiry: '20220101', refusedSince: null },
  // CIV-7983: over 90 days ended, and our last check couldn't download its file.
  { slug: 'cat-savannah', name: 'Chatham Area Transit', center: [-81.09, 32.08], timezone: 'America/New_York', lastFeedExpiry: '20250420', feedCheckProblem: 'download' },
];
const catalog = buildAgencyCatalog(CONFIGS, 'public').agencies as unknown as Agency[];
const ENDED = { 'simi-valley': /schedule ended on Jun\w* 1, 2025\.$/, taft: /schedule ended on Jan\w* 1, 2022\. Times will show again when the agency publishes a new schedule\.$/, 'cat-savannah': /schedule ended on Apr\w* 20, 2025\.$/ };
const EXP = { 'simi-valley': 'June 1, 2025', taft: 'January 1, 2022', 'cat-savannah': 'April 20, 2025' };

function cardText(slug: keyof typeof ENDED) {
  const direction = { routeId: 'A', directionId: 0, tier: '30', serviceClass: 'regular', headway: 30, headwayByPeriod: { midday: 30 }, routeShortName: 'A', routeLongName: 'Main', routeType: 3, day: 'Weekday', headsign: 'Downtown' } as unknown as ShapeProperties;
  render(
    <RouteCardHeadway
      currentRoute={{ routeShortName: 'A', routeLongName: 'Main', directions: [direction] }}
      routeSlug={slug} routeAgency={catalog.find(a => a.slug === slug)} setSelectedAgencySlug={undefined} setSelectedRoute={() => {}}
      maxHeadway={Infinity} period="midday" setPeriod={() => {}} directionGroups={[{ dirId: 0, realTier: [direction], span: [] }]}
      hideSpan={false} routeIsStale selectedRouteOutOfFilter={false} expDateStr={EXP[slug]} hoveredBranch={null} setHoveredBranch={() => {}}
    />,
  );
  return screen.getByTestId('route-card-schedule-ended').textContent;
}

function pageText(slug: keyof typeof ENDED) {
  const config = CONFIGS.find(c => c.slug === slug)!;
  const agency = {
    slug, name: config.name, displayName: config.name, city: 'Town', region: 'California', country: 'United States', timezone: config.timezone, routeCount: 1,
    routes: [{ name: 'A', longName: null, mode: 3, midday: 30, am: 30, pm: 30, evening: 30, overnight: null }], sat: true, sun: true,
    validThrough: `${config.lastFeedExpiry.slice(0, 4)}-${config.lastFeedExpiry.slice(4, 6)}-${config.lastFeedExpiry.slice(6)}`,
    ...(mayHaveNewerFile(config) ? { mayHaveNewerFile: true } : {}),
  } as unknown as AgencyPageSummary;
  render(<MemoryRouter><AgencyPage data={agencyPageData(agency, [agency], null)} /></MemoryRouter>);
  return screen.getByTestId('agency-schedule-ended').textContent;
}

describe('a schedule over 90 days ended, with and without a newer file seen (CIV-7943)', () => {
  it('the map catalog marks only the agency whose newer file our check has seen', () => {
    expect(catalog.map(a => [a.slug, 'mayHaveNewerFile' in a])).toEqual([['simi-valley', true], ['taft', false], ['cat-savannah', true]]);
  });

  it('a newer file seen: the route card and the agency page only say the schedule ended', () => {
    expect(cardText('simi-valley')).toMatch(ENDED['simi-valley']);
    expect(pageText('simi-valley')).toMatch(ENDED['simi-valley']);
  });

  it('the last download failed: both only say the schedule ended (CIV-7983)', () => {
    expect(cardText('cat-savannah')).toMatch(ENDED['cat-savannah']);
    expect(pageText('cat-savannah')).toMatch(ENDED['cat-savannah']);
  });

  it('none seen: both keep saying when times will show again', () => {
    expect(cardText('taft')).toMatch(ENDED.taft);
    expect(pageText('taft')).toMatch(ENDED.taft);
  });
});
