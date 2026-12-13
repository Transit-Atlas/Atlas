#!/usr/bin/env node
/**
 * CIV-5082: publish a research story, after Ryan's OK. Moves Atlas-Editorial/site/stories/<slug>/ into Atlas at
 * src/research/<slug>/ (its page, copy, data and tests), turning its `@atlas/<path>` imports into relative ones, and removes
 * it from the Editorial checkout (git rm there; commit both repos). Then it prints the steps that need a person: its address
 * goes into FEATURE_ROUTES (shared/rules/flags.ts), its route into main.tsx and its card into src/data/research.ts, its
 * words into shared/researchStories.ts, and a changelog entry. Until those are done, `npm run check:no-drafts` fails, which is
 * the point: nothing reaches Atlas half-published.
 *
 *   node scripts/ops/publish-story.mjs <slug>
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { homedir } from 'node:os';

const slug = process.argv[2];
if (!slug || !/^[a-z0-9-]+$/.test(slug)) { console.error('Usage: node scripts/ops/publish-story.mjs <slug>'); process.exit(2); }
const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const editorial = resolve(process.env.ATLAS_EDITORIAL_DIR || join(homedir(), 'Developer/Code/Platforms/Atlas-Editorial'));
const from = join(editorial, 'site', 'stories', slug);
const to = join(root, 'src', 'research', slug);
if (!existsSync(from)) { console.error(`publish-story: no story at ${from}`); process.exit(1); }
if (existsSync(to)) { console.error(`publish-story: ${relative(root, to)} already exists`); process.exit(1); }

cpSync(from, to, { recursive: true });
const files = (dir) => readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : [p]; });
for (const f of files(to).filter(p => /\.(ts|tsx)$/.test(p))) {
  const text = readFileSync(f, 'utf8').replace(/(['"])@atlas\/([^'"]+)\1/g, (_, q, path) => {
    let rel = relative(dirname(f), join(root, path));
    if (!rel.startsWith('.')) rel = `./${rel}`;
    return `${q}${rel}${q}`;
  });
  writeFileSync(f, text);
}
// A story's shared Editorial helpers (site/shared/) are copied in beside it only when it imports them.
const shared = files(to).some(f => /from ['"]\.\.\/\.\.\/shared\//.test(readFileSync(f, 'utf8')));
execFileSync('git', ['-C', editorial, 'rm', '-r', '-q', join('site', 'stories', slug)]);
console.log(`publish-story: moved ${slug} to ${relative(root, to)} and removed it from Atlas-Editorial (commit both repos).`);
console.log(`Next, by hand:
  1. its address into FEATURE_ROUTES (shared/rules/flags.ts), read by its copy instead of researchStoryPath/researchPagePath;
  2. its words into shared/researchStories.ts (a published entry, not a *_DRAFT), its card into src/data/research.ts;
  3. its route in src/main.tsx (index.ts's lazy page); delete index.ts;
  4. its SEO entry (shared/seo.ts) and vercel.json rewrite; its share pictures (if any) into public/assets/research/share/;
  5. a map view (index.ts's mapView, Overnight or Bustang): App.tsx imports its panel again in place of draftMapPanel;
  6. a changelog entry; then npm run check:no-drafts and the story's tests.${shared ? '\n  It imports Editorial site/shared/ helpers: bring those in too (shared/noticeCopy, src/components/research).' : ''}`);
