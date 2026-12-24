// Live's report pages (Summary, Full report, agency) load and fail through one LiveReportShell, so their
// loading line and error page cannot drift apart again. A fourth report page that hand-builds its own shell
// fails here too.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = resolve(__dirname, '..');
const read = (f: string) => readFileSync(resolve(dir, f), 'utf8');
const PAGES = ['LiveRoutePage.tsx', 'LiveExplorePage.tsx', 'LiveAgencyPage.tsx'];

describe('Live report pages share one shell', () => {
  it('Summary, Full report and agency pages render through LiveReportShell', () => {
    for (const f of PAGES) expect(read(f)).toMatch(/<LiveReportShell\b/);
  });
  it('none of them hand-builds a page shell or loading line', () => {
    for (const f of PAGES) {
      const src = read(f);
      expect(src).not.toMatch(/<DocsPageLayout\b|<PageShell\b|<EmptyPage\b/);
      expect(src).not.toMatch(/loadingText\(/);
      expect(src).not.toMatch(/try \{ return withNiceNames\(/);
    }
  });
  it('no other top-level Live page hand-builds a shell either', () => {
    for (const f of readdirSync(dir).filter(f => f.endsWith('.tsx') && f !== 'LiveReportShell.tsx')) {
      expect(read(f), f).not.toMatch(/<DocsPageLayout\b|<PageShell\b|<EmptyPage\b/);
    }
  });
  it('the shell owns the loading line, the error page and the name fallback', () => {
    const src = read('LiveReportShell.tsx');
    expect(src).toMatch(/<EmptyPage\b/);
    // CIV-6163: its loading line and failed-load line are the shared PageLoadState, naming loadingTitle.
    expect(src).toMatch(/<PageLoadState state="loading" what=\{loadingTitle\}/);
    expect(src).toMatch(/export function withNiceNamesOrRaw\(/);
    expect(src).toMatch(/catch \{ return v3; \}/);
  });
});
