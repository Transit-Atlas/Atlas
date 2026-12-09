import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * CIV-4697 (Ryan, on "Live isn't available here. These cities have it:": "This isnt the wording format we use in situations
 * like this elsewhere"): a sentence typed straight into a component skips the patterns in docs/style/TEXT.md (Patterns) and
 * the one copy source, shared/noticeCopy.ts. noticeTextGuard.test.ts catches the known notice components by name; this
 * catches any sentence in src/components, src/pages and src/apps (CIV-4779: pages and apps added): JSX text, a placeholder, title, aria-label or alt, or a quoted string, that has
 * at least three words and ends in . ? ! … or :.
 *
 * BASELINE holds the sentences still inline today, per file. It can only shrink: a new one fails, and a file that drops
 * below its count fails too until the count here is lowered, so a moved sentence can't be quietly replaced.
 */
const SRC = resolve(__dirname, '../..');
const DIRS = ['components', 'pages', 'apps'].map(d => join(SRC, d));

const BASELINE: Record<string, number> = {
  // A typeof check inside the back link, not text.
  'CardBack.tsx': 1,
  // The About panel's one-line description.
  'components/InfoPanel.tsx': 1,
  // The report form's opening prompt.
  'components/Interval/cardUi/reportButton.tsx': 1,
  // The export dialog's description.
  'components/MapExportDialog.tsx': 1,
  // The footer's tagline.
  'components/SiteFooter.tsx': 1,
  // The system-map pile's caption (a figure caption, not a notice).
  'components/FrequentServiceMapPile.tsx': 1,
  // CIV-4779: pages and apps. Long-form prose (the Docs page, the research stories' text) is an article, not a notice;
  // it stays with its page. Page intros and captions are a page's own lines.
  'pages/AboutDocsPage.tsx': 154,
  'apps/AirportStory.tsx': 6,
  'apps/FalloffStory.tsx': 15,
  'apps/FreeChildFaresPage.tsx': 7,
  'apps/FrequentServiceStory.tsx': 26,
  'apps/BustangConnections.tsx': 1,
  'pages/AboutPage.tsx': 1,
  'pages/AgencyPage.tsx': 1,
  'pages/ChangelogPage.tsx': 1,
  'apps/ResearchPage.tsx': 1,
  // Internal diagnostics pages (never public): their metric definitions and empty line.
  'pages/DiagnosticsPerformancePage.tsx': 3,
  'pages/DiagnosticsUnevenPage.tsx': 1,
  // Live's route-page sections: method lines and chart captions, in Live's lane (shared/noticeCopy.ts header).
  'apps/live/components/sections/LateByHourSection.tsx': 2,
  'apps/live/components/sections/MethodSection.tsx': 1,
  'apps/live/components/sections/RunTimeSection.tsx': 1,
  'apps/live/components/sections/WorstStopsSection.tsx': 1,
};

const PATTERNS = [
  />\s*((?:[A-Z{][^<>\n]*?)\b[a-z’]+ [a-z’]+\b[^<>\n]*?[.?!…:])\s*</g,
  /(?:placeholder|title|aria-label|alt)="([A-Z][^"\n]*\s[^"\n]*\s[^"\n]*[.?!…])"/g,
  /['`]([A-Z][a-z’']+(?: [^'`\n${}]+){2,}[.?!…])['`]/g,
];

const stripComments = (src: string) =>
  src.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const inlineSentences = (src: string): string[] => {
  const code = stripComments(src);
  return PATTERNS.flatMap(p => [...code.matchAll(p)].map(m => m[1]));
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

describe('no notice sentences typed into components (CIV-4697)', () => {
  const found = Object.fromEntries(
    DIRS.flatMap(files)
      .map(f => [relative(SRC, f), inlineSentences(readFileSync(f, 'utf8'))] as const)
      .filter(([, hits]) => hits.length > 0),
  );

  it('no file has more inline sentences than its baseline (move new ones to shared/noticeCopy)', () => {
    const over = Object.entries(found)
      .filter(([file, hits]) => hits.length > (BASELINE[file] ?? 0))
      .map(([file, hits]) => `${file}: ${hits.join(' | ')}`);
    expect(over).toEqual([]);
  });

  it('the baseline only shrinks (lower a count when a sentence moves out)', () => {
    const under = Object.entries(BASELINE)
      .filter(([file, count]) => (found[file]?.length ?? 0) < count)
      .map(([file, count]) => `${file}: baseline ${count}, now ${found[file]?.length ?? 0}`);
    expect(under).toEqual([]);
  });

  it('catches the kinds of text it is for', () => {
    expect(inlineSentences('<p>{mode} isn’t available here. These cities have it:</p>')).toHaveLength(1);
    expect(inlineSentences('<p className="x">Could not load agency data.</p>')).toHaveLength(1);
    expect(inlineSentences('<textarea placeholder="Describe what you saw and what you expected." />')).toHaveLength(1);
    expect(inlineSentences("{side === 'after' ? 'Bustang drops nobody off here this day.' : null}")).toHaveLength(1);
    expect(inlineSentences('<p>{AGENCY_DATA_LOAD_FAILED}</p>')).toEqual([]);
    expect(inlineSentences('<button>Retry</button>')).toEqual([]);
  });
});
