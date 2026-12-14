import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CIV-5761 (Ryan, 2026-12-14: "is the spacding off here between paras"): the legal pages' intro paragraphs sat a section's gap
 * (space-y-8) apart while a section's sat space-y-2 apart. The docs-style pages (Terms, Privacy, Docs) take their paragraph gap
 * from DOCS_PARAGRAPH_GAP, never a typed space-y, and the legal intro is one block so its paragraphs aren't a section gap apart.
 */
const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');

describe('docs paragraph gap (CIV-5761)', () => {
  it('Terms, Privacy and Docs sections use DOCS_PARAGRAPH_GAP, not a typed space-y', () => {
    for (const f of ['src/pages/LegalPage.tsx', 'src/pages/AboutDocsPage.tsx']) {
      const src = read(f);
      expect(src, f).toMatch(/function Section\b[\s\S]*?DOCS_PARAGRAPH_GAP/);
      const section = src.slice(src.indexOf('function Section'), src.indexOf('\n}\n', src.indexOf('function Section')));
      expect(section, f).not.toMatch(/space-y-\d/);
    }
  });
  it("the legal intro's paragraphs sit in one DOCS_PARAGRAPH_GAP block", () => {
    expect(read('src/pages/LegalPage.tsx')).toMatch(/<div className=\{DOCS_PARAGRAPH_GAP\}>\{doc\.intro\.map/);
  });
  it("a research story's intro and method take the story's paragraph gap (STORY_PARAGRAPH_GAP), not a typed space-y", () => {
    for (const f of ['src/components/research/ResearchHeader.tsx', 'src/components/research/ResearchMethod.tsx']) {
      const src = read(f);
      expect(src, f).toMatch(/STORY_PARAGRAPH_GAP/);
      expect(src, f).not.toMatch(/space-y-\d/);
    }
  });
  it('the lead under a page title is PAGE_TITLE_LEAD, never typed out again (CIV-5766)', () => {
    const typed = 'mt-4 max-w-2xl text-base leading-7';
    for (const f of ['src/components/ui/EmptyPage.tsx', 'src/pages/RegionPage.tsx', 'src/pages/AgencyPage.tsx', 'src/pages/AgenciesIndexPage.tsx', 'src/pages/AreaPage.tsx']) {
      const src = read(f);
      expect(src, f).toMatch(/PAGE_TITLE_LEAD/);
      expect(src, f).not.toContain(typed);
    }
  });
});
