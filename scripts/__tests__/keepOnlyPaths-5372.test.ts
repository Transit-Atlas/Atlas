/**
 * CIV-5372 (#1681): refresh run 49058773064 published, but its agency pages pull request failed. create-pull-request
 * stashed the whole checkout (still holding the refreshed config/agencies files), moved to main, where the refresh pull
 * request had just merged, and the pop conflicted on marta.json. A step now keeps only that pull request's own files.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';

const ROOT = new URL('../..', import.meta.url).pathname;
const SCRIPT = join(ROOT, '.github/scripts/keep-only-paths.sh');
type Step = { name?: string; uses?: string; if?: string; run?: string; with?: { branch?: string; 'add-paths'?: string } };

describe('keep-only-paths.sh (CIV-5372)', () => {
  const seen: string[] = [];
  it('puts every changed tracked file outside the kept paths back to HEAD, staged or not, and keeps the rest', () => {
    const dir = mkdtempSync(join(tmpdir(), 'keep-only-'));
    try {
      const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
      git('init', '-q'); git('config', 'user.email', 't@example.invalid'); git('config', 'user.name', 't');
      mkdirSync(join(dir, 'config/agencies'), { recursive: true }); mkdirSync(join(dir, 'shared/data'), { recursive: true });
      writeFileSync(join(dir, 'config/agencies/marta.json'), 'old\n');
      writeFileSync(join(dir, 'config/agencies/drt.json'), 'old\n');
      writeFileSync(join(dir, 'shared/data/agency-pages.json'), 'old\n');
      git('add', '.'); git('commit', '-qm', 'base');
      writeFileSync(join(dir, 'config/agencies/marta.json'), 'refreshed\n');
      writeFileSync(join(dir, 'config/agencies/drt.json'), 'refreshed\n'); git('add', 'config/agencies/drt.json');
      writeFileSync(join(dir, 'shared/data/agency-pages.json'), 'regenerated\n');
      writeFileSync(join(dir, 'untracked.txt'), 'x\n');
      execFileSync('bash', [SCRIPT, 'shared/data/agency-pages.json', 'vercel.json'], { cwd: dir, encoding: 'utf8' });
      expect(readFileSync(join(dir, 'config/agencies/marta.json'), 'utf8')).toBe('old\n');
      expect(readFileSync(join(dir, 'config/agencies/drt.json'), 'utf8')).toBe('old\n');
      expect(readFileSync(join(dir, 'shared/data/agency-pages.json'), 'utf8')).toBe('regenerated\n');
      expect(readFileSync(join(dir, 'untracked.txt'), 'utf8')).toBe('x\n');
      expect(git('status', '--short').split('\n').filter(Boolean).sort()).toEqual([' M shared/data/agency-pages.json', '?? untracked.txt']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('refuses to run with no path to keep', () => {
    expect(() => execFileSync('bash', [SCRIPT], { cwd: ROOT, stdio: 'pipe' })).toThrow();
  });
  // Every bot pull request step with add-paths that follows another pull request step in its job (the refresh's and the
  // rebuild's agency pages) first keeps only its own files.
  for (const file of readdirSync(join(ROOT, '.github/workflows')).filter(f => f.endsWith('.yml'))) {
    const wf = load(readFileSync(join(ROOT, '.github/workflows', file), 'utf8')) as { jobs: Record<string, { steps?: Step[] }> };
    for (const [job, { steps = [] }] of Object.entries(wf.jobs)) {
      const prs = steps.map((s, i) => [s, i] as const).filter(([s]) => s.uses?.startsWith('peter-evans/create-pull-request'));
      for (const [pr, i] of prs.slice(1)) {
        if (!pr.with?.['add-paths']) continue;
        it(`${file} > ${job} > ${pr.name} keeps exactly its own files first`, () => {
          const keep = steps.slice(prs[0][1], i).reverse().find(s => s.run?.includes('keep-only-paths.sh'));
          expect(keep?.if).toBe(pr.if);
          const kept = keep!.run!.replace('bash .github/scripts/keep-only-paths.sh', '').trim().split(/\s+/).sort();
          expect(kept).toEqual(pr.with!['add-paths']!.trim().split(/\s+/).sort());
        });
        seen.push(`${file} ${job}`);
      }
    }
  }
  it('covers the refresh and the rebuild', () => {
    expect(seen.sort()).toEqual(['rebuild-release.yml publish', 'refresh-feeds.yml refresh']);
  });
});
