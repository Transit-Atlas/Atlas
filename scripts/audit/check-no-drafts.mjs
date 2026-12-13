#!/usr/bin/env node
/**
 * CIV-5082 (Ryan, 2026-12-11, picked 1): research drafts live only in the private Atlas-Editorial repo; public Atlas holds
 * published stories and the shared story code. This fails, in the pre-commit hook and in CI, when a draft lands in Atlas:
 *  - a `*_DRAFT` story constant exported from src/ or shared/ (a draft's words);
 *  - a research page address (researchStoryPath / researchPagePath) set anywhere but FEATURE_ROUTES (shared/rules/flags.ts),
 *    where every page Atlas ships is declared;
 *  - a story data file in src/data that no Atlas code imports (a draft's data left behind);
 *  - Atlas code importing the Atlas-Editorial checkout, other than the dev-server loader.
 * Publishing a story moves it in with its address added to FEATURE_ROUTES, after Ryan's OK.
 *
 *   node scripts/audit/check-no-drafts.mjs          exit 1 with each problem
 *   node scripts/audit/check-no-drafts.mjs --staged  only the staged files (the pre-commit hook)
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const LOADER = new Set(['scripts/editorialDrafts.ts', 'scripts/audit/check-no-drafts.mjs', 'src/vite-env.d.ts', 'vite.config.ts', 'vitest.config.ts']);
const ROUTES_FILE = 'shared/rules/flags.ts';
const PATHS_FILE = 'shared/rules/paths.ts';

/** Problems in a set of tracked files, given each file's text. */
export function draftLeaks(files, read) {
  const problems = [];
  const code = files.filter(f => /^(src|shared|api|workers|pipeline|scripts)\/.*\.(ts|tsx|mjs|js)$/.test(f) && !/(__tests__\/|\.test\.)/.test(f));
  for (const f of code) {
    const text = read(f);
    for (const m of text.matchAll(/export const (\w+_DRAFT)\b/g)) problems.push(`${f}: exports a draft story (${m[1]}); drafts live in Atlas-Editorial`);
    if (f !== ROUTES_FILE && f !== PATHS_FILE && /\bresearch(Story|Page)Path\(/.test(text)) problems.push(`${f}: sets a research page address; declare published pages in FEATURE_ROUTES (${ROUTES_FILE})`);
    if (!LOADER.has(f) && /(?:from|import\(|require\()\s*['"][^'"]*(?:Atlas-Editorial|virtual:research-drafts)/.test(text) && !/researchDrafts\.ts$/.test(f)) problems.push(`${f}: reads the Atlas-Editorial checkout; only the dev-server loader (scripts/editorialDrafts.ts) may`);
  }
  const data = files.filter(f => /^src\/data\/[^/]+\.json$/.test(f));
  if (data.length) {
    const all = code.map(f => read(f)).join('\n');
    for (const f of data) if (!all.includes(basename(f))) problems.push(`${f}: no Atlas code reads it (a draft's data?); drafts live in Atlas-Editorial`);
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = execSync('git ls-files', { encoding: 'utf8' }).split('\n').filter(Boolean);
  const staged = process.argv.includes('--staged')
    ? new Set(execSync('git diff --cached --name-only --diff-filter=ACMR', { encoding: 'utf8' }).split('\n').filter(Boolean))
    : null;
  // Staged mode reads the staged files only, but the whole tree for "who reads this data file".
  const problems = draftLeaks(files, f => readFileSync(f, 'utf8')).filter(p => !staged || staged.has(p.split(':')[0]));
  if (problems.length) {
    console.error(`check-no-drafts (CIV-5082): a research draft is in Atlas.\n${problems.map(p => `  ${p}`).join('\n')}`);
    process.exit(1);
  }
}
