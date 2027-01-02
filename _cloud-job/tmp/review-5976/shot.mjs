import { createRequire } from 'node:module'; import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(process.cwd() + '/')('playwright'); const OUT = '/tmp/review-5976/out'; mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const today = '2027-01-02', at = i => new Date(Date.parse(today + 'T17:00:00Z') - i * 864e5).toISOString();
const perDay = [0, 2, 0, 0, 9, 1, 0, 3, 0, 0, 5, 0, 1, 0, 4, 0, 6, 2, 0, 0, 1, 7, 0, 3, 0, 2, 0, 1];
const rows = perDay.flatMap((n, i) => Array.from({ length: n }, (_, q) => ({ hour: at(i).slice(0, 13), tester: `made-up-${q % 3}`, q: `q${i}-${q}`, tags: q % 2 ? 'external' : 'internal', calls: 1 + (q * 7 + i) % 6 })));
const usageDays = perDay.slice(0, 7).map((n, i) => ({ date: at(i).slice(0, 10), calls: n * 3, questions: n })).reverse();
const tester = { name: 'made-up-link', created_at: at(20), revoked_at: null, calls: 40, calls_7d: 12, questions: 9, questions_7d: 4, kind: 'tester', rows: [], automated: false };
const T = n => ({ input: n, cacheRead: n * 20, cacheWrite: n * 2, output: 3e6 });
const build = { readAt: at(0), days: Array.from({ length: 34 }, (_, i) => [{ tool: 'Claude', chat: 'ux', day: at(i).slice(0, 10), tokens: T(4e7 + (i * 37 % 11) * 1e7) }, { tool: 'Codex', day: at(i).slice(0, 10), tokens: T((i % 4) * 1e7) }]).flat(), work: Array.from({ length: 34 }, (_, i) => ({ day: at(i).slice(0, 10), yourMinutes: (i * 53) % 400, aiMinutes: (i * 91) % 2000, messages: i * 7 % 90, commits: i % 5 ? i * 13 % 60 : 0 })), apiSpend: { firstDate: at(33).slice(0, 10), totalUsd: 12.5, byDay: { [at(1).slice(0, 10)]: 3, [at(6).slice(0, 10)]: 9.5 } }, launcherChats: ['ux'] };
const SIZES = { pc: { viewport: { width: 1300, height: 900 } }, phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } };
async function context(size, theme) {
  const ctx = await b.newContext({ ...SIZES[size], deviceScaleFactor: 1 });
  await ctx.addInitScript(t => localStorage.setItem('theme', t), theme);
  await ctx.route(/\/mcp-testers(\?|$)/, r => { const u = r.request().url(); r.fulfill({ json: /overview=1/.test(u) ? { available: true, today, rows, before: [] } : /usage=1/.test(u) ? { available: true, days: usageDays, complete: true } : /agencyCalls/.test(u) ? { calls: [] } : /name=/.test(u) ? { calls: [] } : { testers: [tester] } }); });
  await ctx.route(/dev-build-stats/, r => r.fulfill({ json: build }));
  return ctx;
}
// geometry of every tile with a bar row
const measure = () => [...document.querySelectorAll('figure')].filter(f => f.querySelector('[role=list]')).map(f => {
  const R = e => e.getBoundingClientRect(), F = R(f), list = f.querySelector('[role=list]'), L = R(list), items = [...list.querySelectorAll('[role=listitem]')];
  const bars = items.map(i => i.querySelector('.rounded-full')).map(x => x && { w: R(x).width, h: +R(x).height.toFixed(1), bg: getComputedStyle(x).backgroundColor, op: getComputedStyle(x).opacity, bottom: +R(x).bottom.toFixed(1) });
  const dates = list.parentElement.parentElement.nextElementSibling, cap = f.querySelector('[data-testid=tile-caption]');
  const ds = dates && dates.getAttribute('aria-hidden') ? [...dates.children].map(c => [c.textContent, Math.round(R(c).left - L.left), Math.round(R(c).right - L.left)]) : null;
  return { name: f.querySelector('figcaption').textContent, tile: Math.round(F.width), row: Math.round(L.width), rowH: L.height, n: items.length, pitch: items.length > 1 ? +(R(items[1]).left - R(items[0]).left).toFixed(2) : 0, col: +R(items[0]).width.toFixed(2), share: Math.round(100 * L.width / (F.width - 24)), barW: [...new Set(bars.map(x => x?.w))], zero: bars.filter(x => x && x.h <= 4).length, looks: [...new Set(bars.map(x => x && `${x.bg} op${x.op}`))], dates: ds, capRight: cap && Math.round(R(cap).right - L.left), border: getComputedStyle(list).borderBottomWidth };
});
async function hoverAll(pg, fig, touch) {
  const items = fig.locator('[role=listitem]'), n = await items.count(), bad = []; let first = null, ys = new Set();
  for (let i = 0; i < n; i++) {
    if (touch) await items.nth(i).tap(); else await items.nth(i).hover();
    const r = await fig.evaluate((f, i) => { const want = f.querySelectorAll('[role=listitem]')[i].querySelector('.sr-only').textContent; const cap = f.querySelector('[data-testid=tile-caption]'); const shown = [...cap.children].filter(c => !c.getAttribute('aria-hidden')).map(c => c.textContent).join(); const el = [...cap.children].find(c => !c.getAttribute('aria-hidden')); const F = f.getBoundingClientRect(), E = el?.getBoundingClientRect(); const cut = E ? E.left < F.left || E.right > F.right || E.top < F.top || [...el.querySelectorAll('*')].some(x => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflow !== 'visible') : null; return { want, shown, cut, lit: f.querySelectorAll('[data-testid=sparkline-hover-column]').length, y: Math.round(f.querySelector('[role=list]').getBoundingClientRect().top - F.top) }; }, i);
    ys.add(r.y); if (i === 0) first = r; if (r.want !== r.shown || r.cut || r.lit !== 1) bad.push({ i, ...r });
  }
  return { n, first, bad: bad.slice(0, 3), badCount: bad.length, barsMove: ys.size > 1 };
}
const shots = {}; const add = (sheet, label, file) => (shots[sheet] ??= []).push([label, file]);
async function open(pg, port, path) { await pg.goto(`http://127.0.0.1:${port}${path}${path.includes('?') ? '&' : '?'}atlas_internal=1`, { waitUntil: 'domcontentloaded' }); }
for (const [name, port] of [['branch', 5470], ['main', 5471]]) for (const theme of ['light', 'dark']) for (const size of ['pc', 'phone']) {
  const key = `${name}-${theme}-${size}`, ctx = await context(size, theme), pg = await ctx.newPage(); pg.on('pageerror', e => console.log('PAGE ERROR', key, e.message.slice(0, 200)));
  for (const [page, path] of [['analytics', '/internal/mcp/analytics'], ['testing', '/internal/mcp/testing'], ['build', '/internal/build-stats']]) {
    try {
      await open(pg, port, path); await pg.waitForSelector('figure [role=list]', { timeout: 90000 }); await pg.waitForTimeout(700);
      for (const n of page === 'analytics' ? [7, 14, 28] : [null]) {
        if (n) { await pg.getByText(`${n} days`, { exact: true }).first().click(); await pg.waitForTimeout(500); }
        await pg.mouse.move(0, 0);
        const m = await pg.evaluate(measure); console.log('M', key, page, n ?? 'default', JSON.stringify(page === 'build' ? m : m.slice(0, name === 'branch' ? 2 : 1)));
        const figs = pg.locator('figure:has([role=list])'); const count = await figs.count();
        const grid = figs.first().locator('xpath=..'); const s = `${OUT}/${key}-${page}-${n ?? 'd'}.png`; await grid.screenshot({ path: s }); add(`${size}-${theme}-${page}`, `${name} ${n ?? ''}`, s);
        if (name === 'branch') for (let i = 0; i < count; i++) { if (page !== 'build' && n && n !== 14 && i) continue; console.log('H', key, page, n, i, JSON.stringify(await hoverAll(pg, figs.nth(i), size === 'phone'))); }
        if (n === 14 || page === 'build') { const f = figs.first(); const it = f.locator('[role=listitem]'); const k = Math.floor(await it.count() * 9 / 14); if (size === 'phone') await it.nth(k).tap(); else await it.nth(k).hover(); await pg.waitForTimeout(300); const s2 = `${OUT}/${key}-${page}-hover.png`; await f.screenshot({ path: s2 }); add(`hover-${theme}-${size}`, `${name} ${page}`, s2); }
      }
    } catch (e) { console.log('FAIL', key, page, e.message.split('\n')[0].slice(0, 200)); await pg.screenshot({ path: `${OUT}/${key}-${page}-fail.png` }); }
  }
  try { await open(pg, port, '/internal/mcp/users'); await pg.getByRole('button', { name: 'made-up-link' }).first().click({ timeout: 90000 }); await pg.waitForSelector('[role=dialog] figure [role=list]', { timeout: 60000 }); await pg.waitForTimeout(600);
    console.log('M', key, 'popup', JSON.stringify(await pg.evaluate(measure)));
    const s = `${OUT}/${key}-popup.png`; await pg.screenshot({ path: s }); add(`popup-${size}`, `${name} ${theme}`, s);
    const figs = pg.locator('[role=dialog] figure:has([role=list])'); for (let i = 0; i < await figs.count(); i++) console.log('H', key, 'popup', i, JSON.stringify(await hoverAll(pg, figs.nth(i), size === 'phone')));
    const s2 = `${OUT}/${key}-popup-hover.png`; await figs.last().screenshot({ path: s2 }); add(`hover-${theme}-${size}`, `${name} popup last day`, s2);
  } catch (e) { console.log('FAIL', key, 'popup', e.message.split('\n')[0].slice(0, 200)); await pg.screenshot({ path: `${OUT}/${key}-popup-fail.png` }); }
  await ctx.close();
  // route cards
  const c2 = await context(size, theme), p2 = await c2.newPage();
  for (const q of ['ttc::7', 'stm::24', 'miway::1', 'octranspo::7', 'translink::6641']) {
    try { await open(p2, port, `/?route=${encodeURIComponent(q)}&day=Weekday&p=midday`); await p2.waitForFunction(() => document.querySelectorAll('.relative.flex.items-end').length >= 20, null, { timeout: 45000 }); await p2.waitForTimeout(1200);
      const info = await p2.evaluate(() => { const col = [...document.querySelectorAll('.relative.flex.items-end')].find(e => e.getBoundingClientRect().width > 0); const row = col.parentElement.parentElement, R = e => e.getBoundingClientRect(); const cols = [...row.children]; const bars = cols.map(c => c.querySelector('.rounded-full')); const first = bars.find(Boolean); row.closest('.relative').parentElement.setAttribute('data-review', '1'); return { row: +R(row).width.toFixed(1), rowH: R(row).height, n: cols.length, pitch: +(R(cols[1]).left - R(cols[0]).left).toFixed(2), col: +R(cols[0]).width.toFixed(2), barW: [...new Set(bars.filter(Boolean).map(x => R(x).width))], blanks: bars.filter(x => !x).length, looks: [...new Set(bars.filter(Boolean).map(x => `${getComputedStyle(x).backgroundColor} op${getComputedStyle(x).opacity}`))], cls: first.className }; });
      console.log('CARD', key, q, JSON.stringify(info));
      const h = p2.locator('[data-review="1"]').first(); const s = `${OUT}/${key}-card-${q.replace(/\W+/g, '')}.png`; await h.screenshot({ path: s }); add(`card-${theme}-${size}`, `${name} ${q}`, s);
      const col = p2.locator('[data-review="1"] .relative.flex.items-end').nth(10); if (size === 'phone') await col.tap({ force: true }); else await col.hover({ force: true }); await p2.waitForTimeout(400); const s2 = s.replace('.png', '-hover.png'); await h.screenshot({ path: s2 }); add(`card-${theme}-${size}`, `${name} ${q} hover`, s2);
    } catch (e) { console.log('FAIL', key, 'card', q, e.message.split('\n')[0].slice(0, 160)); }
  }
  await c2.close();
}
const sp = await (await b.newContext({ viewport: { width: 1400, height: 800 } })).newPage();
for (const [sheet, list] of Object.entries(shots)) { await sp.setContent(`<body style="font:13px sans-serif;background:#888;margin:8px;display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start">${list.map(([t, f]) => `<div><div>${t}</div><img style="max-width:1370px" src="data:image/png;base64,${readFileSync(f).toString('base64')}"></div>`).join('')}</body>`); await sp.waitForTimeout(300); await sp.screenshot({ path: `${OUT}/sheet-${sheet}.png`, fullPage: true }); }
await b.close();
