import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FEATURES } from '../../shared/config';
import { ABOUT_HEADLINE, aboutProductsHeading } from '../../shared/noticeCopy';
import AboutPage from '../pages/AboutPage';
import { newestResearch, RESEARCH } from '../data/research';
import { atlasBrandText } from '../components/AtlasBrand';
import { RESEARCH_DRAFTS } from '../apps/researchDrafts';

describe('About page (CIV-1206 D)', () => {
  it('keeps the header and footer logos on the About page (CIV-1312)', () => {
    render(<AboutPage />);
    const logos = screen.getAllByRole('link', { name: atlasBrandText() });
    expect(logos.length).toBeGreaterThanOrEqual(2);
    for (const logo of logos) expect(logo).toHaveAttribute('href', '/about');
  });

  it('shows the headline beside the map picture, in a light and a dark version', () => {
    const { container } = render(<AboutPage />);
    // CIV-6351: the line follows the Live switch (aboutHeadline), Ryan's pick where Live is off.
    expect(screen.getByRole('heading', { level: 1, name: ABOUT_HEADLINE })).toBeInTheDocument();
    const map = [...container.querySelectorAll('img')].filter(img => img.getAttribute('src')?.startsWith('/assets/about/'));
    expect(map.map(img => [img.getAttribute('src'), !!img.closest(img.getAttribute('src')!.includes('-dark.') ? '.theme-dark-only' : '.theme-light-only')])).toEqual([
      ['/assets/about/atlas-routes-toronto-light.webp', true],
      ['/assets/about/atlas-routes-toronto-dark.webp', true],
    ]);
    // Decorative: the headline beside it says what Atlas is.
    for (const img of map) expect(img).toHaveAttribute('alt', '');
  });

  // CIV-5333: the button shows only with a story to list (showResearchLinks).
  it.runIf(FEATURES.researchApps && RESEARCH.length > 0)('links to the research as “Explore Research” (CIV-1780)', () => {
    render(<AboutPage />);
    expect(screen.getByRole('link', { name: 'Explore Research' })).toBeInTheDocument();
  });

  // CIV-5082: every story is a draft in Atlas-Editorial for now, so About shows no research row.
  it.runIf(FEATURES.researchApps && RESEARCH.length === 0)('shows no research row while no story is published (CIV-5082)', () => {
    render(<AboutPage />);
    expect(screen.queryByRole('region', { name: 'Explore Our Research' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Explore Research' })).toBeNull(); // CIV-5333
  });

  it.runIf(FEATURES.researchApps && RESEARCH.length > 0)('lists the newest research as story tiles in a region named by its heading', () => {
    render(<AboutPage />);
    const row = screen.getByRole('region', { name: 'Explore Our Research' });
    const links = within(row).getAllByRole('link');
    expect(links.map(a => a.getAttribute('href'))).toEqual(newestResearch(3).map(e => e.href));
    for (const entry of newestResearch(3)) {
      const tile = links.find(a => a.getAttribute('href') === entry.href)!;
      expect(within(tile).getByText(entry.linkText)).toBeInTheDocument();
      expect([...tile.querySelectorAll('img')].map(img => img.getAttribute('src'))).toEqual(entry.picture ? [`${entry.picture}-light.${entry.pictureExt ?? 'svg'}`, `${entry.picture}-dark.${entry.pictureExt ?? 'svg'}`] : []);
    }
  });

  // CIV-5750 (Ryan, 2026-12-14: "like the homepage should have any actual stories that basically need no more edits so that
  // might mean we dont show any on the homepage right now idk"): the research row shows only stories published into Atlas
  // (src/data/research.ts), never a draft, even on the dev server where the drafts load. Ryan, the same day, on Schedules
  // Mostly Hold's home card: "this is defintiely a fuckn draft look at it": it went back to drafts, so the row hides.
  it('never shows a draft story in the research row (CIV-5750)', () => {
    render(<AboutPage />);
    const shown = (screen.queryByRole('region', { name: 'Explore Our Research' }) ? within(screen.getByRole('region', { name: 'Explore Our Research' })).queryAllByRole('link') : []).map(a => a.getAttribute('href'));
    const drafts = new Set(RESEARCH_DRAFTS.map(d => d.href));
    expect(shown.filter(h => h && drafts.has(h))).toEqual([]);
    expect(shown.every(h => RESEARCH.some(e => e.href === h))).toBe(true);
  });

  it("says what Atlas is in Ryan's words, with no trip planner or live alerts line (CIV-1733)", () => {
    const { container } = render(<AboutPage />);
    expect(screen.getByText('Atlas gathers published agency schedules in one place. Planners, researchers and advocates can compare routes across cities, time periods and modes, and see the patterns in scheduled service.')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/trip plan|live alerts|does not replace/i);
  });
});

describe('research share pictures (CIV-1206)', () => {
  it('gives every research page that has a picture a well-formed address', () => {
    for (const e of RESEARCH.filter(r => r.picture)) expect(e.picture).toMatch(/^\/assets\/research\/share\/[a-z-]+$/);
  });
});

// CIV-5108, CIV-5224 (Ryan picked 1; CIV-5752: full-size cards): one full card per product, in place of Where / When / How often and the
// AI assistant card.
describe('About product cards (CIV-5108, CIV-5224)', () => {
  it('shows a card per product with its link, and no Where / When / How often', () => {
    const { container } = render(<AboutPage />);
    const shown = [true, FEATURES.live, FEATURES.studio, FEATURES.aiAssistant].filter(Boolean).length;
    expect(screen.getByRole('heading', { name: aboutProductsHeading(shown) })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Understand the network beyond the route map.' })).toBeNull();
    for (const name of ['Where', 'When', 'How often']) expect(screen.queryByRole('heading', { level: 3, name })).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Try Atlas' })).toHaveLength(2);
    // CIV-5752 (Ryan picked 1): full cards, so each product card draws its picture and none draws an empty picture area.
    const cards = container.querySelectorAll('section[aria-labelledby="products-heading"] picture');
    expect(cards).toHaveLength(shown * 2); // a light and a dark version each
    expect(container.querySelectorAll('[data-empty-picture]')).toHaveLength(0);
  });
});
