/**
 * CIV-5733 (Ryan: "The transition when opening/closing apps/modes etc needs to be fixed"): opens and closes every app's tab in
 * the top bar with real clicks, on the map and in Studio, recording the bar each drawn frame. Fails when a pair swaps its
 * controls instead of folding them. The tabs are read from the bar, so a new app is covered without adding it here.
 *
 * Usage: npx tsx scripts/ci/topBarFold.ts <origin>   (e.g. http://localhost:5190). Exit 1 on any failure.
 */
import { launchBrowser } from '../lib/headless.mjs';
import { FREQUENCY_PATH, STUDIO_PATH } from '../../shared/rules/paths';
import { foldFrames, foldProblem, type BarFrame } from './topBarFoldRules';

/** The longest a recording runs; it ends sooner, once the bar has changed and then stood still for STILL_FRAMES drawn frames. */
const RECORD_MS = 12_000;
const STILL_FRAMES = 40;
const SETTLE_MS = 2500;
const TABS = '[data-map-overlay="top-bar"] [data-mode-tab]';

// A string, not a function: tsx's helpers (__name) don't exist in the page.
const RECORDER = `window.__recordBar = (ms, stillFrames) => new Promise(done => {
  const frames = []; const start = performance.now(); let moved = false, still = 0, was = '';
  const bar = document.querySelector('[data-map-overlay="top-bar"]');
  const seen = el => {
    const r = el.getBoundingClientRect(); let left = r.left, right = r.right, opacity = 1;
    for (let x = el; x && x !== document.body; x = x.parentElement) {
      const s = getComputedStyle(x); opacity *= +s.opacity;
      if (x !== el && s.overflowX !== 'visible') { const q = x.getBoundingClientRect(); left = Math.max(left, q.left); right = Math.min(right, q.right); }
    }
    const width = Math.max(0, right - left); return [width, width > 1 ? opacity : 0];
  };
  const frame = () => {
    const now = {};
    for (const el of bar.querySelectorAll('button, a')) {
      // By its text, or the first words of its label: a tab's label says more once it is open ("History 40+, Back to frequency map").
      const name = ((el.textContent || '').trim() || (el.getAttribute('aria-label') || '').split(',')[0]).slice(0, 24); if (!name) continue;
      const [w, o] = seen(el); const had = now[name]; now[name] = had ? [Math.max(had[0], w), Math.max(had[1], o)] : [w, o];
    }
    frames.push(now);
    const key = JSON.stringify(now); if (was && key !== was) { moved = true; still = 0; } else still++; was = key;
    if (performance.now() - start < ms && !(moved && still >= stillFrames)) requestAnimationFrame(frame); else done(frames);
  };
  requestAnimationFrame(frame);
});`;

async function main() {
  const origin = process.argv[2];
  if (!origin) { console.error('Usage: npx tsx scripts/ci/topBarFold.ts <origin>'); process.exit(2); }
  const browser = await launchBrowser();
  let failed = false;
  let pairs = 0;
  try {
    for (const path of [FREQUENCY_PATH, STUDIO_PATH]) {
      const page = await browser.newPage({ viewport: { width: 1400, height: 800 }, deviceScaleFactor: 1 });
      await page.addInitScript(RECORDER);
      await page.goto(`${origin}${path}`, { waitUntil: 'load' });
      const ready = await page.waitForSelector(TABS, { timeout: 30_000 }).catch(() => null);
      if (!ready) { console.log(`${path}: no tabs in this build`); if (path === FREQUENCY_PATH) failed = true; await page.close(); continue; }
      await page.waitForTimeout(SETTLE_MS * 2);
      // Each tab by the first words of its label, which stay the same open or closed.
      const names = await page.$$eval(TABS, els => els.filter(e => e.getBoundingClientRect().width > 0).map(e => (e.getAttribute('aria-label') ?? '').split(',')[0]));
      for (const name of names.filter(Boolean)) {
        const tab = page.locator(`${TABS}[aria-label^="${name}"]`).first();
        for (const what of ['open', 'close']) {
          const was = await tab.getAttribute('aria-pressed');
          const recording = page.evaluate(`window.__recordBar(${RECORD_MS}, ${STILL_FRAMES})`) as Promise<BarFrame[]>;
          await tab.click();
          const frames = await recording;
          // A tab that can't open here only shows its note (Live away from a Live city): nothing opened, so nothing to fold.
          if (await tab.getAttribute('aria-pressed') === was) { console.log(`${path} ${what} ${name}: not available here, skipped`); await page.waitForTimeout(SETTLE_MS); break; }
          const problem = foldProblem(frames);
          console.log(`${path} ${what} ${name}: ${problem ?? `ok, ${foldFrames(frames).partWay} part-way frames`}`);
          if (problem) failed = true;
          pairs++;
          await page.waitForTimeout(SETTLE_MS);
        }
      }
      await page.close();
    }
  } finally { await browser.close(); }
  if (!pairs) { console.error('No app was opened'); failed = true; }
  process.exit(failed ? 1 : 0);
}

void main();
