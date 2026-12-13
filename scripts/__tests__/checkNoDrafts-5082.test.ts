// CIV-5082 (Ryan, 2026-12-11, picked 1): research drafts live only in Atlas-Editorial. The guard (scripts/audit/check-no-drafts.mjs)
// runs in the pre-commit hook and CI; this runs it in the guard set too, and checks it catches each kind of leak.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error: a plain-node .mjs script with no type file.
import { draftLeaks } from '../audit/check-no-drafts.mjs';

const tree = () => execSync('git ls-files', { encoding: 'utf8' }).split('\n').filter(Boolean);

describe('no research draft in Atlas (CIV-5082)', () => {
  it('the tree has none', () => {
    expect(draftLeaks(tree(), (f: string) => readFileSync(f, 'utf8'))).toEqual([]);
  });

  it('catches a draft story, a new page address, orphan story data and an import of the checkout', () => {
    const files: Record<string, string> = {
      'shared/researchStories.ts': "export const AIRPORT_STORY_DRAFT = { path: '/research/airports/story' };",
      'shared/rules/flags.ts': "nightService: researchPagePath('night'),",
      'src/apps/AirportStory.tsx': "const path = researchStoryPath('airports');",
      'src/apps/Loader.tsx': "import d from '../../../Atlas-Editorial/site/stories/airports';",
      'src/data/airport-hourly.json': '{}',
    };
    const problems = draftLeaks(Object.keys(files), (f: string) => files[f]).join('\n');
    expect(problems).toMatch(/shared\/researchStories\.ts: exports a draft story \(AIRPORT_STORY_DRAFT\)/);
    expect(problems).toMatch(/src\/apps\/AirportStory\.tsx: sets a research page address/);
    expect(problems).not.toMatch(/^shared\/rules\/flags\.ts:/m);
    expect(problems).toMatch(/src\/apps\/Loader\.tsx: reads the Atlas-Editorial checkout/);
    expect(problems).toMatch(/src\/data\/airport-hourly\.json: no Atlas code reads it/);
  });
});
