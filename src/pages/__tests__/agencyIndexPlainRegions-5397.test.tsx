/**
 * CIV-5397 (Ryan, 2026-12-13: "just looks like too many links on this page", picked 1): on /agencies a province or state
 * heading is plain text, not a link, even where its region page exists (r.href). The agencies under it stay links, and the
 * region pages stay, linked from each agency page and the sitemap.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import AgenciesIndexPage from '../AgenciesIndexPage';
import type { AgencyIndexData } from '../../../shared/agencyIndex';

const DATA: AgencyIndexData = {
  areas: [],
  groups: [{
    country: 'Canada',
    regions: [{ region: 'Alberta', href: '/region/alberta', agencies: [{ slug: 'calgary', name: 'Calgary Transit', shortName: 'Calgary Transit', routes: 160 } as never] }],
  }],
  agencyCount: 1,
  releaseDate: null,
} as AgencyIndexData;

afterEach(cleanup);

describe('/agencies region headings are plain text (CIV-5397)', () => {
  it('Alberta is a heading with no link, though its region page exists', () => {
    render(<MemoryRouter><AgenciesIndexPage data={DATA} /></MemoryRouter>);
    const heading = screen.getByRole('heading', { name: 'Alberta' });
    expect(heading.querySelector('a')).toBeNull();
    expect(document.querySelector('a[href="/region/alberta"]')).toBeNull();
  });
  it('the agencies under it stay links', () => {
    render(<MemoryRouter><AgenciesIndexPage data={DATA} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: /Calgary Transit/ })).toBeTruthy();
  });
});
