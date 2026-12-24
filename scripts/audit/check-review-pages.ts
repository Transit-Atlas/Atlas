/**
 * CIV-4965: check review pages against the two-picture cap (scripts/reviewPictureCap.ts). Every chat runs it on its page
 * before sending it anywhere:
 *   npx tsx scripts/audit/check-review-pages.ts civ-1234 [civ-5678 ...]
 * With no names it checks every page in ../_review (or REVIEW_DIR) whose index.html changed on or after the cap's
 * start, 2026-12-09; older pages are left as they were sent.
 * CIV-5559: a page also fails when its stylesheet or an <img> file doesn't resolve (scripts/reviewPageFiles.ts).
 * CIV-6367: and when it shows a picture over 1.5x smaller than its own width (scripts/reviewPictureScale.ts), on pages
 * changed from 2026-12-18 on (or named).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { REVIEW_CAP_START, reviewPageProblem } from '../reviewPictureCap.js';
import { reviewPageMissingFiles } from '../reviewPageFiles.js';
import { REVIEW_SCALE_START, reviewPageScaleProblem } from '../reviewPictureScale.js';

function reviewDir(): string {
  if (process.env.REVIEW_DIR) return resolve(process.env.REVIEW_DIR);
  for (const candidate of ['../_review', 'public/_review', '../Atlas-worktrees/_review']) {
    if (existsSync(candidate)) return resolve(candidate);
  }
  throw new Error('review folder not found: set REVIEW_DIR');
}

const dir = reviewDir();
const names = process.argv.slice(2);
const pages = (names.length ? names : readdirSync(dir).filter(name => !name.startsWith('_') && !name.startsWith('.')))
  .map(name => ({ name, file: join(dir, name, 'index.html') }))
  .filter(({ file }) => existsSync(file))
  .filter(({ file }) => names.length > 0 || statSync(file).mtimeMs >= REVIEW_CAP_START);

for (const name of names) if (!existsSync(join(dir, name, 'index.html'))) {
  console.error(`check-review-pages: no page ${name} in ${dir}`);
  process.exitCode = 1;
}

let failed = 0;
for (const { name, file } of pages) {
  const html = readFileSync(file, 'utf8');
  const problem = [
    reviewPageProblem(html, names.length ? REVIEW_CAP_START : statSync(file).mtimeMs),
    reviewPageMissingFiles(html, join(dir, name)),
    names.length || statSync(file).mtimeMs >= REVIEW_SCALE_START ? reviewPageScaleProblem(html, join(dir, name)) : null,
  ].filter(Boolean).join('; ');
  if (problem) {
    failed++;
    console.error(`FAIL ${name}: ${problem}`);
  }
}
console.log(`check-review-pages: ${pages.length} page(s) checked, ${failed} failed`);
if (failed) process.exitCode = 1;
