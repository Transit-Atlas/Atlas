/** CIV-5333 (Atlas-Internal#1666): one rule decides every link to the research index, so none opens an empty one. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FEATURES } from '../../../shared/config';
import { RESEARCH, showResearchLinks, type ResearchEntry } from '../research';

const story = { href: '/research/x', kind: 'Story', title: 'x', body: 'x', linkText: 'x', published: '2026-12-12', picture: 'x' } as unknown as ResearchEntry;

describe('research links (CIV-5333)', () => {
  it('show only where the research pages show and there is a story to list', () => {
    expect(showResearchLinks([])).toBe(false);
    expect(showResearchLinks([story])).toBe(FEATURES.researchApps);
    expect(showResearchLinks()).toBe(FEATURES.researchApps && RESEARCH.length > 0);
  });
  it('the header, footer and About page ask the one rule, never the flag alone', () => {
    for (const f of ['src/components/SiteHeader.tsx', 'src/components/SiteFooter.tsx', 'src/pages/AboutPage.tsx']) {
      const code = readFileSync(f, 'utf8');
      expect(code, f).not.toMatch(/FEATURES\.researchApps/);
      expect(code, f).toContain('showResearchLinks()');
    }
  });
});
