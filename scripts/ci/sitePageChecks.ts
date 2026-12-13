/**
 * CIV-4473: Lighthouse (performance, accessibility, best practices) and axe on five pages of a local build, on a phone and a
 * desktop, written as the GitHub job summary. Report-only: it never fails the job; score thresholds are their own item.
 *
 * Usage: npx tsx scripts/ci/sitePageChecks.ts <origin> <outDir>   (e.g. http://127.0.0.1:4173 lighthouse-out)
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { FREQUENCY_PATH, STUDIO_PATH, agencyPagePath } from '../../shared/rules/paths';
import { studioPath } from '../../shared/studioAgencies';

// A sample agency and route with a page of each kind; any agency in config/agencies would do.
const SAMPLE_AGENCY = 'ttc';
const SAMPLE_ROUTE = '504';

/** The five pages checked, each through the path helper every link to it uses. */
const CHECKED_PAGES: ReadonlyArray<{ name: string; path: string }> = [
  { name: 'Home', path: '/' },
  { name: 'Map', path: FREQUENCY_PATH },
  { name: 'Agency page', path: agencyPagePath(SAMPLE_AGENCY) },
  { name: 'Route (Studio schedules)', path: studioPath({ page: 'schedules', agency: SAMPLE_AGENCY, route: SAMPLE_ROUTE }) },
  { name: 'Studio', path: STUDIO_PATH },
];

const FORMS = [
  { name: 'phone', lighthouse: [] as string[], viewport: { width: 390, height: 844 }, isMobile: true },
  { name: 'desktop', lighthouse: ['--preset=desktop'], viewport: { width: 1350, height: 940 }, isMobile: false },
] as const;
const CATEGORIES = ['performance', 'accessibility', 'best-practices'] as const;

type LighthouseResult = { scores: Partial<Record<(typeof CATEGORIES)[number], number | null>>; failing: Array<{ id: string; title: string }>; error?: string };
type AxeResult = { violations: Array<{ id: string; impact: string | null; help: string; nodes: number }>; error?: string };

function runLighthouse(url: string, form: (typeof FORMS)[number], chromePath: string, outFile: string): LighthouseResult {
  const run = spawnSync('npx', ['--yes', 'lighthouse@12', url, '--quiet', '--output=json', `--output-path=${outFile}`,
    `--only-categories=${CATEGORIES.join(',')}`, '--chrome-flags=--headless=new --no-sandbox', ...form.lighthouse], {
    env: { ...process.env, CHROME_PATH: chromePath }, encoding: 'utf8', timeout: 240_000,
  });
  if (run.status !== 0) return { scores: {}, failing: [], error: (run.stderr || run.error?.message || 'lighthouse failed').trim().split('\n').slice(-1)[0] };
  const report = JSON.parse(readFileSync(outFile, 'utf8'));
  const scores: LighthouseResult['scores'] = {};
  for (const c of CATEGORIES) scores[c] = report.categories?.[c]?.score ?? null;
  const counted = new Set<string>(CATEGORIES.flatMap(c => (report.categories?.[c]?.auditRefs ?? [])
    .filter((r: { weight: number }) => r.weight > 0).map((r: { id: string }) => r.id)));
  const failing = [...counted].map(id => report.audits[id]).filter(a => a && a.score != null && a.score < 0.9)
    .map(a => ({ id: a.id as string, title: a.title as string }));
  return { scores, failing };
}

async function runAxe(url: string, form: (typeof FORMS)[number], axePath: string): Promise<AxeResult> {
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ viewport: form.viewport, isMobile: form.isMobile })).newPage();
    await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
    await page.addScriptTag({ path: axePath });
    const violations = await page.evaluate(async () => {
      const r = await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; impact: string | null; help: string; nodes: unknown[] }> }> } })
        .axe.run({ resultTypes: ['violations'] });
      return r.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length }));
    });
    return { violations };
  } catch (e) {
    return { violations: [], error: (e as Error).message.split('\n')[0] };
  } finally {
    await browser.close();
  }
}

const pct = (s: number | null | undefined) => (s == null ? '–' : String(Math.round(s * 100)));

async function main(): Promise<void> {
  const [origin = 'http://127.0.0.1:4173', outDir = 'lighthouse-out'] = process.argv.slice(2);
  mkdirSync(outDir, { recursive: true });
  const chromePath = chromium.executablePath();
  const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
  const rows: string[] = [];
  const lhIssues = new Map<string, { title: string; pages: Set<string> }>();
  const axeIssues = new Map<string, { help: string; impact: string | null; nodes: number; pages: Set<string> }>();
  const errors: string[] = [];
  for (const p of CHECKED_PAGES) {
    for (const form of FORMS) {
      const url = origin + p.path;
      const where = `${p.name} (${form.name})`;
      const lh = runLighthouse(url, form, chromePath, join(outDir, `${p.name.replace(/\W+/g, '-')}-${form.name}.json`));
      const axe = await runAxe(url, form, axePath);
      if (lh.error) errors.push(`Lighthouse, ${where}: ${lh.error}`);
      if (axe.error) errors.push(`axe, ${where}: ${axe.error}`);
      for (const f of lh.failing) {
        const e = lhIssues.get(f.id) ?? { title: f.title, pages: new Set<string>() };
        e.pages.add(where);
        lhIssues.set(f.id, e);
      }
      for (const v of axe.violations) {
        const e = axeIssues.get(v.id) ?? { help: v.help, impact: v.impact, nodes: 0, pages: new Set<string>() };
        e.nodes += v.nodes;
        e.pages.add(where);
        axeIssues.set(v.id, e);
      }
      rows.push(`| ${p.name} \`${p.path}\` | ${form.name} | ${CATEGORIES.map(c => pct(lh.scores[c])).join(' | ')} | ${axe.error ? '–' : axe.violations.length} |`);
    }
  }
  const impactRank: Record<string, number> = { critical: 0, serious: 1, moderate: 2, minor: 3 };
  const md = [
    '## Lighthouse and axe (report only, CIV-4473)',
    '',
    '| Page | Device | Performance | Accessibility | Best practices | axe rules failed |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
    '### Top axe issues',
    ...([...axeIssues].sort(([, a], [, b]) => (impactRank[a.impact ?? ''] ?? 4) - (impactRank[b.impact ?? ''] ?? 4) || b.pages.size - a.pages.size).slice(0, 10)
      .map(([id, e]) => `- **${id}** (${e.impact ?? 'n/a'}): ${e.help}. ${e.nodes} elements on ${e.pages.size} of ${rows.length} page views`)),
    ...(axeIssues.size ? [] : ['- none']),
    '',
    '### Top Lighthouse issues',
    ...([...lhIssues].sort(([, a], [, b]) => b.pages.size - a.pages.size).slice(0, 10)
      .map(([id, e]) => `- **${e.title}** (\`${id}\`): on ${e.pages.size} of ${rows.length} page views`)),
    ...(lhIssues.size ? [] : ['- none']),
    ...(errors.length ? ['', '### Runs that failed', ...errors.map(e => `- ${e}`)] : []),
    '',
  ].join('\n');
  writeFileSync(join(outDir, 'summary.md'), md);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  else process.stdout.write(md);
}

main().catch(e => {
  // Report-only: a broken run is said in the summary, never a failed job.
  const md = `## Lighthouse and axe (report only, CIV-4473)\n\nThe check could not run: ${(e as Error).message}\n`;
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  console.error(e);
});
