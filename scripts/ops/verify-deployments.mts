// Checks each hosted site serves its app shell and its own mode's catalog (docs/engineering/BRANCH_WORKFLOW.md).
// CIV-5030: Vercel's Bot Protection answers any plain fetch (node, curl) with a 429 challenge page, so the check
// loads each address in a real headless browser, which passes the challenge, instead of weakening the firewall.
// Beta and preview sit behind a "challenge all beta traffic" rule (CIV-1761) that only a person can pass, so a
// challenge there is reported as SKIP, never as a pass.
// Run it through the heavy-job queue: ../_tools/run-heavy.sh --shots npm run verify:deployments
import type { Page, Response } from 'playwright';
import { BETA_SITE_URL, PREVIEW_SITE_URL, SITE_URL } from '../../shared/rules/paths';
import { INTERNAL_TEST_PARAM } from '../../shared/internalTest';
import { launchBrowser } from '../lib/headless.mjs';

// CIV-5028: the site addresses come from shared/rules/paths.ts; the env overrides are as before.
const deployments = [
  { name: 'public', mode: 'public', url: process.env.ATLAS_PUBLIC_URL ?? SITE_URL, gated: false },
  { name: 'preview', mode: 'preview', url: process.env.ATLAS_PREVIEW_URL ?? PREVIEW_SITE_URL, gated: true },
  { name: 'beta', mode: 'beta', url: process.env.ATLAS_BETA_URL ?? BETA_SITE_URL, gated: true },
];

/** How long a challenge page may take to clear before the address counts as failed. */
const CHALLENGE_TIMEOUT_MS = 30_000;

/** Vercel's challenge page, or Cloudflare's (beta since Dec 18, www from its move: CIV-6009). */
const challenged = (response: Response) => [response.headers()['x-vercel-mitigated'], response.headers()['cf-mitigated']].includes('challenge');

class ChallengeNotCleared extends Error {}

/** Opens `url` and returns its last top-level response once any firewall challenge has cleared. */
async function load(page: Page, url: string): Promise<Response> {
  const responses: Response[] = [];
  const record = (response: Response) => {
    if (response.request().isNavigationRequest() && response.frame() === page.mainFrame()) responses.push(response);
  };
  page.on('response', record);
  try {
    // The challenge page reloads itself when solved, which can cut the first navigation short.
    await page.goto(url, { waitUntil: 'domcontentloaded' }).catch(error => { if (!responses.length) throw error; });
    const deadline = Date.now() + CHALLENGE_TIMEOUT_MS;
    while (responses.length && challenged(responses.at(-1)!) && Date.now() < deadline) await page.waitForTimeout(250);
    const last = responses.at(-1);
    if (!last) throw new Error('no response');
    if (challenged(last)) throw new ChallengeNotCleared(`firewall challenge did not clear in ${CHALLENGE_TIMEOUT_MS / 1000}s`);
    await page.waitForLoadState('domcontentloaded');
    return last;
  } finally {
    page.off('response', record);
  }
}

let failed = false;
const browser = await launchBrowser();

try {
  for (const deployment of deployments) {
    const base = deployment.url.replace(/\/$/, '');
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      const shell = await load(page, `${base}/?${INTERNAL_TEST_PARAM}=1&deployment-check=${Date.now()}`);
      const html = await shell.text();
      if (!shell.ok() || !html.includes('Atlas')) {
        throw new Error(`app shell returned HTTP ${shell.status()}`);
      }

      const catalog = await load(page, `${base}/data/catalog-${deployment.mode}.json?deployment-check=${Date.now()}`);
      const contentType = catalog.headers()['content-type'] ?? '';
      const body = await catalog.text();
      if (!catalog.ok() || !contentType.includes('application/json')) {
        throw new Error(`catalog returned HTTP ${catalog.status()} as ${contentType || 'unknown content type'}`);
      }
      const payload = JSON.parse(body);
      if (!Array.isArray(payload.agencies)) {
        throw new Error('catalog does not contain an agencies array');
      }

      console.log(`PASS ${deployment.name}: ${payload.agencies.length} agencies in catalog-${deployment.mode}.json`);
    } catch (error) {
      if (deployment.gated && error instanceof ChallengeNotCleared) {
        console.log(`SKIP ${deployment.name}: behind the beta gate (CIV-1761)`);
        continue;
      }
      failed = true;
      console.error(`FAIL ${deployment.name}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}

if (failed) {
  console.error('Deployment verification failed. Check the Vercel project environment and deployment commit.');
  process.exit(1);
}
