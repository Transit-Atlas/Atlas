import { ATLAS_MODE, FEATURE_ROUTES, FEATURES } from '../../shared/config';
import { showResearchLinks } from '../data/research';
import AppLink from './ui/AppLink';
import { BETA_SITE_URL } from '../../shared/seo';
import AtlasLogo from './AtlasLogo';
import { ATLAS_BYLINE, FOOTER_LINKS_LABEL, LEGAL_LINKS_LABEL, SITE_FOOTER_LABEL } from '../../shared/noticeCopy';
import { FOOTER_HEADINGS, PAGE_NAMES } from '../../shared/pageNames';
import { ABOUT_HOME_PATH } from './SiteHeader';
import { ABOUT_PATH, AGENCY_INDEX_PATH, CHANGELOG_PATH, DOCS_PATH, PRIVACY_PATH, TERMS_PATH } from '../../shared/pagePaths';
import { LIVE_PRODUCT_PATH, MCP_PRODUCT_PATH, STUDIO_PRODUCT_PATH, HOME_PATH } from '../../shared/rules/paths';
import { LIVE_MAP_TITLE } from '../../shared/liveWording';

type FooterLink = { href: string; label: string };

const LINK = 'text-[var(--accent)] hover:underline';

// Sm-and-up grid templates by link-column count: the logo column, then one column per group (static strings for Tailwind).
// CIV-5793 (Ryan: "why does the learn column look wider than the rest"): the link columns were sized by their words, so
// Learn, holding What's New, came out widest. Each is now the same width (6.5rem, wider than any column's words), never
// narrower than its own words, so the columns sit evenly apart.
const GRID_COLS: Record<number, string> = {
  3: 'sm:grid-cols-[1fr_repeat(3,minmax(max-content,6.5rem))] sm:gap-x-20',
  // CIV-1699: a fourth column (beta's Product) tightens the gaps below 1024px so all four fit beside the logo; CIV-5793:
  // tighter still below 768px, so the four keep one width there too.
  4: 'sm:grid-cols-[1fr_repeat(4,minmax(max-content,6.5rem))] sm:gap-x-6 md:gap-x-10 lg:gap-x-20',
};
const SPAN_COLS: Record<number, string> = { 3: 'sm:col-span-3', 4: 'sm:col-span-4' };

// Only pages that exist in this deployment are linked (these routes are feature-gated in main.tsx); a column with no
// links isn't shown, so public, where Studio and Live are off, keeps Explore, Learn and Atlas.
// CIV-4300 (Ryan, 2026-12-06): "Explore could have Map under it. then product shouldnt rlly have for planners or for
// researchers under it bc those arent the product lol Live/Studio etc are. then under atlas can have about and Agencies."
// Learn stays as it was (Ryan left it untouched); What's New moved to the bottom row beside Terms and Privacy (Ryan picked 1);
// For Planners and For Researchers stay out (CIV-4352 decides later).
/** Learn's place among the link columns: Explore (always shown, it holds the map) then Learn (always shown, it holds Docs). */
const LEARN_COLUMN = 1;

export function footerGroups(): { title: string; links: FooterLink[] }[] {
  const groups = [
    {
      title: FOOTER_HEADINGS.explore,
      links: [{ href: HOME_PATH, label: PAGE_NAMES.map }],
    },
    {
      title: FOOTER_HEADINGS.learn,
      links: [
        { href: DOCS_PATH, label: PAGE_NAMES.docs },
        ...(showResearchLinks() ? [{ href: FEATURE_ROUTES.research, label: PAGE_NAMES.research }] : []),
      ],
    },
    {
      // Each shows where its own feature shows (local only today).
      title: FOOTER_HEADINGS.product,
      links: [
        ...(FEATURES.studio ? [{ href: STUDIO_PRODUCT_PATH, label: PAGE_NAMES.studio }] : []),
        ...(FEATURES.live ? [{ href: LIVE_PRODUCT_PATH, label: LIVE_MAP_TITLE }] : []),
        // CIV-4898: the MCP's product page, by its short name (CIV-5373; the page itself is titled PAGE_NAMES.aiAssistant), where its page shows (FEATURES.aiAssistant: local now, public when the MCP opens).
        ...(FEATURES.aiAssistant ? [{ href: MCP_PRODUCT_PATH, label: PAGE_NAMES.mcp }] : []),
      ],
    },
    {
      title: FOOTER_HEADINGS.atlas,
      links: [
        { href: ABOUT_PATH, label: PAGE_NAMES.about },
        { href: AGENCY_INDEX_PATH, label: PAGE_NAMES.agencies },
      ],
    },
  ];
  return groups.filter(group => group.links.length > 0);
}

/**
 * CIV-4495: the bottom row's links, one cell per link column so each sits under its column. CIV-1630 (Ryan, option 1):
 * "Beta" on the public site only; beta doesn't link to itself. CIV-4300 (Ryan, picked 1): What's New sits in this row,
 * under Learn (Ryan, 2026-12-08: "i asked for the whats new to be underneath learn not explore"). Learn is the second column.
 */
export function legalCells(columnCount: number): { href: string; label: string; external?: boolean }[][] {
  const cells: { href: string; label: string; external?: boolean }[][] = Array.from({ length: columnCount }, () => []);
  if (ATLAS_MODE === 'public') cells[0].push({ href: BETA_SITE_URL, label: PAGE_NAMES.betaLink, external: true });
  cells[LEARN_COLUMN].push({ href: CHANGELOG_PATH, label: PAGE_NAMES.whatsNew });
  cells[Math.max(1, columnCount - 2)].push({ href: TERMS_PATH, label: PAGE_NAMES.termsLink });
  cells[columnCount - 1].push({ href: PRIVACY_PATH, label: PAGE_NAMES.privacyLink });
  return cells;
}

/** The shared page footer; its logo opens the About home page, like the header's (#1509). */
export default function SiteFooter() {
  const groups = footerGroups();
  const columns = GRID_COLS[groups.length] ? groups.length : 3;
  return (
    <footer className="mt-8 pt-5 sm:[html[data-consent-prompt]_&]:pb-28 text-sm text-[var(--text-dim)]" aria-label={SITE_FOOTER_LABEL}>
      <div className={`grid grid-cols-3 gap-x-4 gap-y-6 ${GRID_COLS[columns]}`}>
        <div className="col-span-3 sm:col-span-1">
          <AtlasLogo href={ABOUT_HOME_PATH} ariaLabel={ATLAS_BYLINE} showMark={false} size="page" />
          {/* Wraps below 1024px so the link columns fit beside it from 640px up. */}
          <p className="mt-2 lg:whitespace-nowrap">From schedule to street.</p>
        </div>
        <nav className={`col-span-3 ${SPAN_COLS[columns]} mb-2 grid grid-cols-subgrid gap-y-5`} aria-label={FOOTER_LINKS_LABEL}>
          {groups.map(group => (
            <div key={group.title}>
              <div className="mb-2 text-xs font-black text-[var(--text-muted)]">{group.title}</div>
              <ul className="space-y-1.5">
                {group.links.map(link => (
                  <li key={link.href}><AppLink className={`whitespace-nowrap ${LINK}`} to={link.href}>{link.label}</AppLink></li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <span className="order-1 col-span-3 -mt-4 sm:order-none sm:col-span-1 sm:mt-0">© {new Date().getFullYear()} Civic Minds.</span>
        {/* CIV-4495: the bottom row lines up with the link columns: Beta under the first column, What's New under Learn, Terms
            under the column before Atlas (Product, or Learn where Product isn't shown) and Privacy under Atlas. */}
        <nav className={`col-span-3 ${SPAN_COLS[columns]} grid grid-cols-subgrid gap-y-1`} aria-label={LEGAL_LINKS_LABEL}>
          {legalCells(groups.length).map((cell, i) => (
            <div key={i} className="flex flex-wrap gap-x-8 gap-y-1">
              {cell.map(link => link.external
                ? <a key={link.href} className={`whitespace-nowrap ${LINK}`} href={link.href}>{link.label}</a>
                : <AppLink key={link.href} className={`whitespace-nowrap ${LINK}`} to={link.href}>{link.label}</AppLink>)}
            </div>
          ))}
        </nav>
      </div>
    </footer>
  );
}
