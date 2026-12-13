// CIV-4911 (Ryan, 2026-12-09: "in studio opening live mode still lfuckng moves the viewpoint of the map omfg"): opens Studio's
// pages from the Studio map, and the main map's Live and History modes, at a set view and fails if the centre or zoom moves. Usage (dev server running):
//   ../_tools/run-heavy.sh node scripts/e2e/studio-modes-keep-view.mjs [http://localhost:5182]
import { launchBrowser, openPage, waitForMap } from '../lib/headless.mjs';

const base = process.argv[2] ?? 'http://localhost:5182';
const VIEWS = [
  { name: 'Toronto (a Live agency in view)', lat: 43.6629, lon: -79.3957, z: 13.25 },
  { name: 'Calgary (no Live agency in view)', lat: 51.0447, lon: -114.0719, z: 12.5 },
  { name: 'Ottawa, zoomed out', lat: 45.4215, lon: -75.6972, z: 9.75 },
];
const view = page => page.evaluate(() => ({ lat: window.__map.getCenter().lat, lon: window.__map.getCenter().lng, z: window.__map.getZoom() }));
const same = (a, b) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lon - b.lon) < 1e-6 && Math.abs(a.z - b.z) < 1e-6;
const failures = [];
const b = await launchBrowser();
try {
  for (const v of VIEWS) {
    // From the Studio map: each page's tab in turn, then closing it.
    const { page, state, ctx } = await openPage(b, { width: 1400, height: 900 });
    await page.goto(`${base}/studio?lat=${v.lat}&lon=${v.lon}&z=${v.z}`);
    await waitForMap(page, state, { hold: 1500, timeout: 120000, onTimeout: 'warn' });
    const start = await view(page);
    for (const tab of [/^Live/, /^Fleet/, /^Schedules/, /^Live/]) {
      const control = page.locator('button,a').filter({ hasText: tab, visible: true }).first();
      if (!(await control.count())) { failures.push(`${v.name}: no ${tab} tab`); continue; }
      try { await control.click({ timeout: 10000 }); } catch { failures.push(`${v.name}: couldn't click ${tab}`); continue; }
      await page.waitForTimeout(5000);
      const now = await view(page);
      if (!same(start, now)) failures.push(`${v.name}, opening ${tab}: moved from ${JSON.stringify(start)} to ${JSON.stringify(now)}`);
    }
    await ctx.close();
    // Straight into a page's address with the view in the link.
    const direct = await openPage(b, { width: 1400, height: 900 });
    await direct.page.goto(`${base}/studio/live?lat=${v.lat}&lon=${v.lon}&z=${v.z}`);
    await waitForMap(direct.page, direct.state, { hold: 1500, timeout: 120000, onTimeout: 'warn' });
    await direct.page.waitForTimeout(5000);
    const d = await view(direct.page);
    if (!same({ lat: v.lat, lon: v.lon, z: v.z }, d)) failures.push(`${v.name}, /studio/live with the view in the link: landed at ${JSON.stringify(d)}`);
    await direct.ctx.close();
    // The main map's own modes (phase 2): Live from its tab, then History from the More menu, then the map again.
    const main = await openPage(b, { width: 1400, height: 900 });
    await main.page.goto(`${base}/?lat=${v.lat}&lon=${v.lon}&z=${v.z}`);
    await waitForMap(main.page, main.state, { hold: 1500, timeout: 120000, onTimeout: 'warn' });
    const mainStart = await view(main.page);
    for (const steps of [[/^Live/], [/^Live/], [/^History/], [/^History/]]) {
      let missing = null;
      for (const step of steps) {
        const control = main.page.locator('button,a,[role="menuitem"]').filter({ hasText: step, visible: true }).first();
        if (!(await control.count())) { missing = step; break; }
        try { await control.click({ timeout: 10000 }); } catch { missing = step; break; }
        await main.page.waitForTimeout(800);
      }
      if (missing) { failures.push(`${v.name}, main map: no ${missing} control`); continue; }
      await main.page.waitForTimeout(5000);
      const now = await view(main.page);
      if (!same(mainStart, now)) failures.push(`${v.name}, main map ${steps.join(' then ')}: moved from ${JSON.stringify(mainStart)} to ${JSON.stringify(now)}`);
    }
    await main.ctx.close();
  }
} finally {
  await b.close();
}
if (failures.length) { console.log(`FAIL ${failures.length}\n${failures.join('\n')}`); process.exit(1); }
console.log(`ok: ${VIEWS.length} views, every Studio page and main-map mode (Live, History) opened without moving the map`);
