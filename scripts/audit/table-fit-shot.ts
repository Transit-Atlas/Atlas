/**
 * CIV-4891 guard (Ryan: "dont wanna have to scroll sideways here too"): every table on the MCP page and Studio's pages
 * fits its box on desktop, at 1280 and 1024 px wide: no sideways scroll and no edge fade. Fails listing each table that
 * overflows. Needs a running dev server (data loads through it); run it through run-heavy.sh (a shot job):
 *
 *   ../_tools/run-heavy.sh --shots npx tsx scripts/audit/table-fit-shot.ts http://localhost:<port> [agency]
 */
import { chromium } from 'playwright';
import { MCP_DOCS_PATH, STUDIO_COVERAGE_PATH } from '../../shared/rules/paths';
import { STUDIO_PAGES, studioPath } from '../../shared/studioAgencies';
import { STUDIO_DEFAULT_AGENCY } from '../../shared/rules/focus.js';

const TABLE_FIT_WIDTHS = [1280, 1024] as const;

const [base, agency = STUDIO_DEFAULT_AGENCY] = process.argv.slice(2);
if (!base) { console.error('Usage: table-fit-shot.ts <base URL> [agency]'); process.exit(2); }
const pages = [MCP_DOCS_PATH, STUDIO_COVERAGE_PATH, ...STUDIO_PAGES.map(page => studioPath({ page, agency, route: null }))];

const browser = await chromium.launch();
const problems: string[] = [];
let tables = 0;
try {
  for (const width of TABLE_FIT_WIDTHS) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    for (const path of pages) {
      // Studio keeps polling, so the network never goes quiet: wait for a table, then a moment for the rest.
      await page.goto(new URL(path, base).href, { waitUntil: 'load' });
      await page.waitForSelector('table', { timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(2000);
      const found = await page.evaluate(() => [...document.querySelectorAll('table')].map(t => {
        // The nearest box that could scroll it sideways, else its parent.
        let box: HTMLElement | null = t.parentElement;
        while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowX)) box = box.parentElement;
        const holder = box ?? t.parentElement!;
        const name = t.querySelector('caption')?.textContent || t.querySelector('th')?.textContent || '(no caption)';
        const fade = !!holder.parentElement?.querySelector(':scope > [data-scroll-fade]');
        // A chart's figures table is for screen readers only (sr-only): nobody scrolls it.
        const visible = t.getBoundingClientRect().width > 0 && !t.closest('.sr-only');
        return { name, visible, over: holder.scrollWidth - holder.clientWidth, fade };
      }));
      for (const f of found.filter(x => x.visible)) {
        tables += 1;
        if (f.over > 1 || f.fade) problems.push(`${width}px ${path}: "${f.name}" overflows its box by ${f.over}px${f.fade ? ' (edge fade showing)' : ''}`);
      }
    }
    await page.close();
  }
} finally {
  await browser.close();
}
if (problems.length) {
  console.error(`Tables wider than their box (${problems.length}):\n${problems.map(p => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(`Every table fits its box: ${tables} tables on ${pages.length} pages at ${TABLE_FIT_WIDTHS.join(' and ')} px.`);
