import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stripComments } from '../../../../shared/__tests__/onlyShrinks';

/**
 * CIV-5005 (Ryan, 2026-12-10, picked 1): every docs-style page (Docs, Terms, Privacy, Changelog, Research, the MCP pages,
 * product pages) uses the shared DocsPageLayout, PageTitle and PageContents "with no page-level width, title style, top
 * gap or menu of its own". A page is docs-style when it renders through DocsPageLayout, McpPageLayout, ResearchHeader or
 * PageHero; each such page fails here on a width column, top gap, h1 or contents menu typed in the page itself. (CIV-5082: the
 * agency-table draft pages and their AgencyTablePage frame moved to Atlas-Editorial.)
 */
const PAGES = execSync('git ls-files src', { encoding: 'utf8' }).split('\n')
  .filter(f => /\.tsx$/.test(f) && !/__tests__\/|\.test\./.test(f))
  .filter(f => !/\/(DocsPageLayout|PageShell|PageContents|PageTitle)\.tsx$|\/ResearchHeader\.tsx$|\/FeaturePageSections\.tsx$|\/McpPageLayout\.tsx$/.test(f))
  .filter(f => /import (DocsPageLayout|McpPageLayout|ResearchHeader)\b|\bPageHero\b/.test(readFileSync(f, 'utf8')));

const RULES: Array<[string, RegExp]> = [
  ['its own top gap (DOCS_TOP_GAP)', /\bpt-\d+ sm:pt-\d+\b/],
  ['its own page column (DOCS_PAGE_COLUMN)', /\bmx-auto\b[^"'`]*\bmax-w-(?:3xl|4xl|5xl)\b|\bmax-w-(?:3xl|4xl|5xl)\b[^"'`]*\bmx-auto\b/],
  ['its own title (PageTitle)', /<h1\b/],
  ['its own contents menu (DocsPageLayout contents)', /import PageContents\b/],
];

describe('docs-style pages set no width, top gap, title or menu of their own (CIV-5005)', () => {
  it('finds the docs-style pages', () => {
    for (const f of ['src/pages/PlannersPage.tsx', 'src/pages/ChangelogPage.tsx', 'src/pages/LegalPage.tsx']) expect(PAGES).toContain(f);
  });

  it('no page types its own', () => {
    const offenders = PAGES.flatMap(f => {
      const src = stripComments(readFileSync(f, 'utf8'));
      return RULES.filter(([, re]) => re.test(src)).map(([what]) => `${f}: ${what}`);
    });
    expect(offenders).toEqual([]);
  });

  it('research pages render through DocsPageLayout, never PageShell directly', () => {
    const research = PAGES.filter(f => /import ResearchHeader\b/.test(readFileSync(f, 'utf8')));
    // CIV-5082: every research page is a draft in Atlas-Editorial for now, so this may find none.
    expect(research.filter(f => !/import DocsPageLayout\b/.test(readFileSync(f, 'utf8')) || /import PageShell\b/.test(readFileSync(f, 'utf8')))).toEqual([]);
  });

  it('the shared header and hero take their widths and top gap from DocsPageLayout', () => {
    for (const f of ['src/components/research/ResearchHeader.tsx', 'src/components/FeaturePageSections.tsx']) {
      const src = stripComments(readFileSync(f, 'utf8'));
      expect(src, f).not.toMatch(/\bpt-\d+ sm:pt-\d+\b|\bmax-w-(?:2xl|3xl|4xl|5xl)\b/);
    }
  });
});
