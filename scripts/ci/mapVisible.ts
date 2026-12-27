/**
 * CIV-7197: opens the built site's map in a real browser, at a desktop and a phone width, and fails when a reader would
 * not see it (`.maplibregl-map { display: none }` passed every merge check). Nothing outside the build is loaded: every
 * other request is refused, so no tiles, data or analytics. scripts/ops/check-vercel.sh runs it on the public build.
 *
 * Usage: npx tsx scripts/ci/mapVisible.ts <dist folder>. Exit 1 when the map is hidden.
 */
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright';
import { INTERNAL_TEST_PARAM } from '../../shared/internalTest';
import { FREQUENCY_PATH } from '../../shared/rules/paths';
import { MAP_PROBE, mapHiddenProblems, type MapReading } from './mapVisibleRules';

const FORMS = [
  { name: 'desktop', viewport: { width: 1350, height: 940 } },
  { name: 'phone', viewport: { width: 390, height: 844 } },
] as const;
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const WAIT_MS = 30_000, SAMPLE_MS = 500;
/** The map must hold this many readings in a row, so a style that lands just after it mounts still counts. */
const CLEAN_IN_A_ROW = 4;

/** The build as the site serves it: the file, its .html or index.html, else the app shell. A missing asset is a 404. */
async function fileFor(dist: string, path: string): Promise<string | null> {
  const asked = join(dist, normalize(decodeURIComponent(path)));
  const shell = path.startsWith('/assets/') ? [] : [join(dist, 'app.html'), join(dist, 'index.html')];
  for (const file of [asked, `${asked}.html`, join(asked, 'index.html'), ...shell]) {
    if ((await stat(file).catch(() => null))?.isFile()) return file;
  }
  return null;
}

async function main() {
  const dir = process.argv[2];
  if (!dir) { console.error('Usage: npx tsx scripts/ci/mapVisible.ts <dist folder>'); process.exit(2); }
  const dist = resolve(dir);
  const server = createServer((req, res) => {
    void (async () => {
      const file = await fileFor(dist, new URL(req.url ?? '/', 'http://localhost').pathname);
      if (!file) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(await readFile(file));
    })().catch(() => res.writeHead(500).end());
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser = await chromium.launch();
  let failed = false;
  try {
    for (const form of FORMS) {
      const page = await browser.newPage({ viewport: form.viewport, deviceScaleFactor: 1 });
      await page.route('**/*', route => (route.request().url().startsWith(`${origin}/`) ? route.continue() : route.abort()));
      const errors: string[] = [];
      page.on('pageerror', e => errors.push(`page error: ${e.message}`));
      await page.goto(`${origin}${FREQUENCY_PATH}?${INTERNAL_TEST_PARAM}=1`, { waitUntil: 'domcontentloaded' });
      let problems = ['the page was never read'];
      let clean = 0;
      for (const end = Date.now() + WAIT_MS; clean < CLEAN_IN_A_ROW && Date.now() < end;) {
        await page.waitForTimeout(SAMPLE_MS);
        problems = mapHiddenProblems(await page.evaluate(MAP_PROBE) as MapReading);
        clean = problems.length ? 0 : clean + 1;
      }
      const ok = clean >= CLEAN_IN_A_ROW;
      console.log(`map on screen, ${form.name}: ${ok ? 'ok' : `FAILED: ${problems.join('; ') || 'it did not stay on screen'}`}`);
      if (!ok) { failed = true; if (errors.length) console.log(errors.slice(0, 5).join(' | ')); }
      await page.close();
    }
  } finally { await browser.close(); server.close(); }
  process.exit(failed ? 1 : 0);
}

void main();
