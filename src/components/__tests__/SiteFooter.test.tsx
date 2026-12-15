import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SiteFooter, { footerGroups, legalCells } from '../SiteFooter';
import { FEATURE_ROUTES, FEATURES } from '../../../shared/config';
import { FOOTER_HEADINGS, PAGE_NAMES, PRODUCT_NAMES } from '../../../shared/pageNames';
import { ABOUT_PATH, AGENCY_INDEX_PATH, CHANGELOG_PATH, DOCS_PATH } from '../../../shared/pagePaths';
import { LIVE_PRODUCT_PATH, MCP_PRODUCT_PATH, STUDIO_PRODUCT_PATH } from '../../../shared/rules/paths';
import { LIVE_MAP_TITLE } from '../../../shared/liveWording';

// A mutable copy of the flags, so each test can turn Studio and Live on (local) or off (public).
vi.mock('../../../shared/config', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../shared/config')>();
  return { ...actual, FEATURES: { ...actual.FEATURES } };
});

// CIV-5333: the Research link follows showResearchLinks (the flag and a story to list); here a story is listed whenever
// the flag is on, so these cases read the columns as before. The no-story case is in src/data/__tests__/researchLinks-5333.
vi.mock('../../data/research', async importOriginal => {
  const actual = await importOriginal<typeof import('../../data/research')>();
  const config = await import('../../../shared/config');
  return { ...actual, showResearchLinks: () => config.FEATURES.researchApps };
});
const flags = FEATURES as { studio: boolean; live: boolean; researchApps: boolean; aiAssistant: boolean };
const original = { studio: flags.studio, live: flags.live, researchApps: flags.researchApps, aiAssistant: flags.aiAssistant };
afterEach(() => { flags.studio = original.studio; flags.live = original.live; flags.researchApps = original.researchApps; flags.aiAssistant = original.aiAssistant; });

describe('SiteFooter', () => {
  it('keeps Terms and Privacy in their own bottom row, not in the link columns', () => {
    render(<SiteFooter />);
    const legal = screen.getByRole('navigation', { name: 'Legal links' });
    expect(within(legal).getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
    expect(within(legal).getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
    // CIV-4300 (Ryan picked 1): What's New sits in the bottom row too.
    expect(within(legal).getByRole('link', { name: PAGE_NAMES.whatsNew })).toHaveAttribute('href', CHANGELOG_PATH);

    const columns = screen.getByRole('navigation', { name: 'Footer links' });
    expect(within(columns).queryByRole('link', { name: 'Terms' })).toBeNull();
    expect(within(columns).queryByRole('link', { name: 'Privacy' })).toBeNull();
    expect(within(columns).queryByRole('link', { name: PAGE_NAMES.whatsNew })).toBeNull();
  });

  // CIV-4300 (Ryan, 2026-12-06): Explore: Map; Product: Live/Studio; Atlas: About and Agencies.
  it('reads Explore: Map; Learn: Docs, Research; Product: Studio, Live; Atlas: About, Agencies (CIV-4300)', () => {
    flags.studio = true;
    flags.live = true;
    flags.researchApps = true;
    flags.aiAssistant = false;
    expect(footerGroups()).toEqual([
      { title: FOOTER_HEADINGS.explore, links: [{ href: '/', label: PAGE_NAMES.map }] },
      { title: FOOTER_HEADINGS.learn, links: [{ href: DOCS_PATH, label: PAGE_NAMES.docs }, { href: FEATURE_ROUTES.research, label: PAGE_NAMES.research }] },
      { title: FOOTER_HEADINGS.product, links: [{ href: STUDIO_PRODUCT_PATH, label: PAGE_NAMES.studio }, { href: LIVE_PRODUCT_PATH, label: LIVE_MAP_TITLE }] },
      { title: FOOTER_HEADINGS.atlas, links: [{ href: ABOUT_PATH, label: PAGE_NAMES.about }, { href: AGENCY_INDEX_PATH, label: PAGE_NAMES.agencies }] },
    ]);
    render(<SiteFooter />);
    expect(screen.getByRole('link', { name: PAGE_NAMES.studio })).toHaveAttribute('href', STUDIO_PRODUCT_PATH);
  });

  // CIV-4899 (Ryan: "should we rename Product in the footer to products plural", "1").
  it('heads the products column "Products" (CIV-4899)', () => {
    flags.studio = true;
    expect(FOOTER_HEADINGS.product).toBe('Products');
    render(<SiteFooter />);
    expect(screen.getByText(FOOTER_HEADINGS.product)).toBeInTheDocument();
    expect(screen.queryByText('Product')).toBeNull();
  });

  // CIV-4898 (Ryan picked it): the MCP's product page sits under Product after Live, only where its page shows.
  it('lists MCP under Product when the MCP is on, and hides it when it is off (CIV-4898)', () => {
    flags.studio = true;
    flags.live = true;
    flags.aiAssistant = true;
    const product = () => footerGroups().find(g => g.title === FOOTER_HEADINGS.product)?.links ?? [];
    expect(product().at(-1)).toEqual({ href: MCP_PRODUCT_PATH, label: PAGE_NAMES.mcp });
    render(<SiteFooter />);
    expect(screen.getByRole('link', { name: PAGE_NAMES.mcp })).toHaveAttribute('href', MCP_PRODUCT_PATH);
    flags.aiAssistant = false;
    expect(product().map(l => l.href)).not.toContain(MCP_PRODUCT_PATH);
  });

  it('hides the MCP link with the rest of Product on public (flags off, CIV-4898)', () => {
    flags.studio = false;
    flags.live = false;
    flags.aiAssistant = false;
    render(<SiteFooter />);
    expect(screen.queryByRole('link', { name: PAGE_NAMES.mcp })).toBeNull();
  });

  it('keeps For Planners and For Researchers out of Product: they are not products (CIV-4300)', () => {
    flags.studio = true;
    flags.live = true;
    const labels = footerGroups().flatMap(g => g.links.map(l => l.label));
    expect(labels).not.toContain(PAGE_NAMES.plannersLink);
    expect(labels).not.toContain(PAGE_NAMES.researchers);
  });

  it('shows no empty Product column, and Learn is just Docs, when Studio, Live and Research are off (public)', () => {
    flags.studio = false;
    flags.live = false;
    flags.researchApps = false;
    flags.aiAssistant = false;
    expect(footerGroups().map(g => g.title)).toEqual([FOOTER_HEADINGS.explore, FOOTER_HEADINGS.learn, FOOTER_HEADINGS.atlas]);
    expect(footerGroups()[1].links).toEqual([{ href: DOCS_PATH, label: PAGE_NAMES.docs }]);
    render(<SiteFooter />);
    expect(screen.queryByText(FOOTER_HEADINGS.product)).toBeNull();
  });

  // CIV-4495: the bottom row lines up with the columns: What's New under Learn ("underneath learn not explore", Ryan,
  // 2026-12-08), Terms under Product (or Learn where Product isn't shown), Privacy under Atlas.
  it('puts Terms under Product and Privacy under Atlas, with What\'s New under Learn (CIV-4495)', () => {
    const labels = (n: number) => legalCells(n).map(cell => cell.map(l => l.label).filter(l => l !== PAGE_NAMES.betaLink));
    expect(labels(4)).toEqual([[], [PAGE_NAMES.whatsNew], [PAGE_NAMES.termsLink], [PAGE_NAMES.privacyLink]]);
    // Public has no Product column: Terms sits under the column before Atlas.
    expect(labels(3)).toEqual([[], [PAGE_NAMES.whatsNew, PAGE_NAMES.termsLink], [PAGE_NAMES.privacyLink]]);
    expect(footerGroups()[1].title).toBe(FOOTER_HEADINGS.learn);
  });
});

// CIV-5373 guard (Ryan: "in the footer should it just be called MCP and not Atlas MCP"; settled by the CIV-4977 decision):
// footer links keep short names, so no footer link reads a product page's title ("Atlas MCP", "Atlas Live", "Atlas Studio").
describe('footer columns are even (CIV-5793)', () => {
  it('gives every link column the same width, not the width of its words', () => {
    const { container } = render(<SiteFooter />);
    const grid = container.querySelector('footer > div')!;
    const n = footerGroups().length;
    expect(grid.className).toContain(`sm:grid-cols-[1fr_repeat(${n},minmax(max-content,6.5rem))]`);
    expect(grid.className).not.toMatch(/_auto/);
  });
});

describe('footer short names (CIV-5373)', () => {
  it('no footer link uses a product page title', () => {
    flags.studio = true;
    flags.live = true;
    flags.aiAssistant = true;
    flags.researchApps = true;
    const titles = new Set<string>([...Object.values(PRODUCT_NAMES), PAGE_NAMES.aiAssistant, PAGE_NAMES.liveProduct, PAGE_NAMES.studioProduct]);
    const labels = [...footerGroups().flatMap(g => g.links), ...legalCells(4).flat()].map(l => l.label);
    expect(labels.filter(l => titles.has(l))).toEqual([]);
    expect(labels).toEqual(expect.arrayContaining([PAGE_NAMES.studio, LIVE_MAP_TITLE, PAGE_NAMES.mcp]));
  });
});
