import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FEATURES } from '../../shared/config';
import { aboutProductsHeading } from '../../shared/noticeCopy';
import AboutPage from '../pages/AboutPage';
import { newestResearch, RESEARCH } from '../data/research';
import { atlasBrandText } from '../components/AtlasBrand';

describe('About page (CIV-1206 D)', () => {
  it('keeps the header and footer logos on the About page (CIV-1312)', () => {
    render(<AboutPage />);
    const logos = screen.getAllByRole('link', { name: atlasBrandText() });
    expect(logos.length).toBeGreaterThanOrEqual(2);
    for (const logo of logos) expect(logo).toHaveAttribute('href', '/about');
  });

  it('shows the headline beside the map picture, in a light and a dark version', () => {
    const { container } = render(<AboutPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Find out how often transit is scheduled to run.' })).toBeInTheDocument();
    const map = [...container.querySelectorAll('img')].filter(img => img.getAttribute('src')?.startsWith('/assets/about/'));
    expect(map.map(img => [img.getAttribute('src'), img.className.split(' ')[0]])).toEqual([
      ['/assets/about/atlas-routes-toronto-light.webp', 'theme-light-only'],
      ['/assets/about/atlas-routes-toronto-dark.webp', 'theme-dark-only'],
    ]);
    // Decorative: the headline beside it says what Atlas is.
    for (const img of map) expect(img).toHaveAttribute('alt', '');
  });

  it.runIf(FEATURES.researchApps)('links to the research as “Explore Research” (CIV-1780)', () => {
    render(<AboutPage />);
    expect(screen.getByRole('link', { name: 'Explore Research' })).toBeInTheDocument();
  });

  // CIV-5082: every story is a draft in Atlas-Editorial for now, so About shows no research row.
  it.runIf(FEATURES.researchApps && RESEARCH.length === 0)('shows no research row while no story is published (CIV-5082)', () => {
    render(<AboutPage />);
    expect(screen.queryByRole('region', { name: 'Explore Our Research' })).toBeNull();
  });

  it.runIf(FEATURES.researchApps && RESEARCH.length > 0)('lists the newest research as story tiles in a region named by its heading', () => {
    render(<AboutPage />);
    const row = screen.getByRole('region', { name: 'Explore Our Research' });
    const links = within(row).getAllByRole('link');
    expect(links.map(a => a.getAttribute('href'))).toEqual(newestResearch(3).map(e => e.href));
    for (const entry of newestResearch(3)) {
      const tile = links.find(a => a.getAttribute('href') === entry.href)!;
      expect(within(tile).getByText(entry.linkText)).toBeInTheDocument();
      expect([...tile.querySelectorAll('img')].map(img => img.getAttribute('src'))).toEqual([`${entry.picture}-light.${entry.pictureExt ?? 'svg'}`, `${entry.picture}-dark.${entry.pictureExt ?? 'svg'}`]);
    }
  });

  it("says what Atlas is in Ryan's words, with no trip planner or live alerts line (CIV-1733)", () => {
    const { container } = render(<AboutPage />);
    expect(screen.getByText('Atlas gathers published agency schedules in one place. Planners, researchers and advocates can compare routes across cities, time periods and modes, and see the patterns in scheduled service.')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/trip plan|live alerts|does not replace/i);
  });

  it('keeps Where, When and How often', () => {
    render(<AboutPage />);
    for (const name of ['Where', 'When', 'How often']) expect(screen.getByRole('heading', { level: 3, name })).toBeInTheDocument();
  });
});

describe('research share pictures (CIV-1206)', () => {
  it('gives every research page a picture', () => {
    for (const e of RESEARCH) expect(e.picture).toMatch(/^\/assets\/research\/share\/[a-z-]+$/);
  });
});

// CIV-5108: the product cards, a dev-only trial on ?productCards; the page is unchanged without it.
describe('About product cards trial (CIV-5108)', () => {
  const withSearch = (search: string) => window.history.replaceState(null, '', `/about${search}`);

  it('keeps today\'s page without the switch', () => {
    withSearch('');
    render(<AboutPage />);
    expect(screen.queryByRole('heading', { name: /ways to look at transit service/ })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Understand the network beyond the route map.' })).toBeInTheDocument();
  });

  it('shows a card per product, each with its picture and link', () => {
    withSearch('?productCards');
    const { container } = render(<AboutPage />);
    withSearch('');
    const shown = [true, FEATURES.live, FEATURES.studio, FEATURES.aiAssistant].filter(Boolean).length;
    expect(screen.getByRole('heading', { name: aboutProductsHeading(shown) })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Understand the network beyond the route map.' })).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Try Atlas' })).toHaveLength(2);
    expect(container.querySelectorAll('section[aria-labelledby="products-heading"] picture.theme-light-only')).toHaveLength(shown);
  });
});
