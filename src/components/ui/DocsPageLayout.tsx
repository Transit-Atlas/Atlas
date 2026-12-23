import type { ReactNode } from 'react';
import PageContents, { type PageContentsLink } from '../PageContents';
import PageShell from './PageShell';

type ContentsItem = { id: string; label: string };

type Props = {
  /** Extra classes for the content column (text size and colour differ between pages). */
  articleClassName?: string;
  /** A research page's "Method" section: at the end of the text column on reading pages, PageShell's slot on wide ones. */
  method?: ReactNode;
  children: ReactNode;
} & (
  | {
      /**
       * Reading pages (Docs, Terms, Privacy, Changelog, Research): a 12rem side column and a 42rem text column.
       * With `contents`, the side column holds the "On this page" menu, which sticks below the sticky site
       * header on wide screens and collapses above the text on phones. Without it the side column stays empty,
       * so the text lines up with the menu pages.
       */
      width?: 'reading';
      contents?: { title?: string; items: readonly ContentsItem[]; links?: readonly PageContentsLink[]; /** The menu's name where it holds only links to other pages (CIV-6921). */ pagesLabel?: string; back?: { href: string; label: string }; updated?: string };
    }
  | {
      /**
       * Data pages (agency, area, agencies index): full-width content in the roomier landing-page gutter. With `contents`
       * (CIV-4535, Ryan: "i liked the sidebar table of contents"), the same side menu as reading pages, in the same column
       * width (CIV-4614, Ryan: "I never asked for it to be wider"); wide tables scroll in ScrollX.
       */
      width: 'wide';
      contents?: { title?: string; items: readonly ContentsItem[]; links?: readonly PageContentsLink[]; /** The menu's name where it holds only links to other pages (CIV-6921). */ pagesLabel?: string; back?: { href: string; label: string }; updated?: string };
    }
);

/**
 * The one layout for docs-style pages: page shell, optional section menu, content width and section spacing.
 * The site header stays pinned to the top while scrolling on every page that uses it.
 */
/**
 * CIV-4978 (Ryan: "the titles here are in different places and the font looks different idk why"): both widths start the page
 * at the same place, the same gutter (PageShell wide, the header's own) and the same top gap, so a page's title sits where
 * every other docs page's does; only the text column's width differs. Guard: docsPageLayoutTitlePlace.test.tsx.
 */
const SHELL_VARIANT = 'wide';
/** The one top gap above a docs-style page's title (also PageHero's, CIV-5005). */
export const DOCS_TOP_GAP = 'pt-10 sm:pt-14';
const TOP_GAP = DOCS_TOP_GAP;
/**
 * CIV-5005 (Ryan, 2026-12-10: "no page-level width, title style, top gap or menu of its own"): the content column of a wide
 * docs page whose figures run wider than reading text (research data pages and stories), and the measure of an intro or
 * hero line (the reading pages' 42rem text column). Pages import these; a guard fails on a page typing its own.
 */
/** @public Read by the Atlas-Editorial research drafts (CIV-5082). */
export const DOCS_PAGE_COLUMN = 'mx-auto max-w-4xl';
export const DOCS_PROSE_WIDTH = 'max-w-2xl';
/** CIV-5761 (Ryan: "is the spacding off here between paras"): the one gap between paragraphs in a docs page's text (Docs,
 *  Terms, Privacy), inside a section and in an intro alike; the article's own gap (space-y-8) is for sections only. */
export const DOCS_PARAGRAPH_GAP = 'space-y-3';
/**
 * CIV-5005 (critic: tables narrowed on the shared column, "Every 20 min15 min weekday"): a wide table's panel runs past the
 * page column, centred, up to the 64rem the widest data pages had, and never past the screen's edge less a 1rem gutter.
 * @public Read by the Atlas-Editorial research drafts (CIV-5082).
 */
export const DOCS_WIDE_TABLE = 'relative left-1/2 w-[calc(100vw-2rem)] max-w-5xl -translate-x-1/2';

export default function DocsPageLayout({ width = 'reading', contents, articleClassName = '', method, children }: Props) {
  // A menu with no entries (a page whose data didn't load, #1717) shows nothing, as on pages without one.
  // A page with no sections of its own but links to other pages (the MCP subpages) keeps the menu for those links.
  const menu = contents && (contents.items.length > 0 || (contents.links?.length ?? 0) > 0 || contents.back) ? contents : undefined;
  if (width === 'wide') {
    const article = <article className={`pb-16 ${TOP_GAP} ${articleClassName}`.trim()}>{children}</article>;
    if (!menu) return <PageShell variant={SHELL_VARIANT} method={method}>{article}</PageShell>;
    return (
      <PageShell variant={SHELL_VARIANT} method={method}>
        <MenuGrid menu={menu} columns="lg:grid-cols-[12rem_minmax(0,1fr)]" menuClassName={TOP_GAP}>{article}</MenuGrid>
      </PageShell>
    );
  }
  const article = (
    <article className={`space-y-8 ${menu ? '' : 'lg:col-start-2'} ${articleClassName}`.replace(/\s+/g, ' ').trim()}>
      {children}
      {method && <section data-research-method className="mt-10 border-t border-[var(--border-primary)] pt-8">{method}</section>}
    </article>
  );
  return (
    <PageShell variant={SHELL_VARIANT}>
      <MenuGrid menu={menu} columns="lg:grid-cols-[12rem_minmax(0,42rem)]" className={TOP_GAP}>{article}</MenuGrid>
    </PageShell>
  );
}

/**
 * #1525 / CIV-4930 (Ryan: "idgi because they should share the same framework code"): the one way both widths place the
 * side menu next to the text. The menu's column runs the article's full height (self-stretch), so the sticky list has
 * room to stay put while the page scrolls; a column sized to the list alone scrolled away with the page.
 */
function MenuGrid({ menu, columns, className = '', menuClassName = '', children }: {
  menu: Props['contents'] | undefined;
  columns: string;
  className?: string;
  menuClassName?: string;
  children: ReactNode;
}) {
  return (
    <div className={`${className} lg:grid ${columns} lg:gap-12 lg:items-start`.trim()}>
      {menu && <div data-contents-column className={`lg:self-stretch ${menuClassName}`.trim()}><PageContents title={menu.title} items={menu.items} links={menu.links} pagesLabel={menu.pagesLabel} back={menu.back} updated={menu.updated} /></div>}
      {children}
    </div>
  );
}
