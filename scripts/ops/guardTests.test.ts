// CIV-5074: the guard tests are a declared set, listed in scripts/ops/guard-tests.txt. A guard reads repo files as text
// (source, workflows, docs) or walks the repo, so `vitest related` never finds it from the files it checks. Worker checks
// (run-checks.sh and the cloud worker-check workflow) and every merge check run the whole list, so a branch meets each
// guard before it merges. Before this, the merge found guards with a name regex and missed cloudOnlyReaders and urlSchema.
//
// This test keeps the list honest: any test that looks like a guard must be on it, and every listed file must exist.
// Guard-list trim (2026-12-17): and nothing `vitest related` already finds may be on it (guardReach.mjs): a test whose
// reads are all of files it imports is found from them, so listing it only made every worker check run it twice.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { guardReason, listReason, readGuardList } from './guardReach.mjs';

const LIST = 'scripts/ops/guard-tests.txt';

// Following ~2,000 tests' import graphs takes a few seconds; under a full guard-set run it passed vitest's 5 s default.
describe('guard tests are a declared set (scripts/ops/guard-tests.txt)', { timeout: 60_000 }, () => {
  const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const rootFiles = new Set(tracked.filter(f => !f.includes('/')));
  const tests = tracked.filter(f => /\.test\.tsx?$/.test(f) && existsSync(f));
  const listed = readGuardList(readFileSync(LIST, 'utf8'));

  it('lists every test that reads repo files as text or walks the repo', () => {
    const set = new Set(listed);
    const missing = tests.flatMap(f => {
      const why = set.has(f) ? null : guardReason(f, readFileSync(f, 'utf8'), rootFiles);
      return why ? [`${f} (${why})`] : [];
    });
    expect(missing, `Add these to ${LIST} so worker and merge checks run them:\n${missing.join('\n')}\n`).toEqual([]);
  });

  it('lists no test that `vitest related` already finds from its imports', () => {
    const found = listed.filter(f => existsSync(f) && !listReason(f, readFileSync(f, 'utf8'), rootFiles));
    expect(found, `\`vitest related\` finds these from their imports; take them off ${LIST}:\n${found.join('\n')}\n`).toEqual([]);
  });

  // CIV-5121: merges join this list with merge=union (.gitattributes), so two branches' new lines both land without a
  // conflict. A union can't keep the lines sorted, so order isn't checked; each test listed once still is.
  it('lists only test files that exist, each once', () => {
    expect(listed.filter(f => !/\.test\.tsx?$/.test(f) || !existsSync(f))).toEqual([]);
    expect(listed.filter((f, i) => listed.indexOf(f) !== i)).toEqual([]);
  });
  it('merges the list with union, so concurrent additions never conflict (CIV-5121)', () => {
    expect(readFileSync('.gitattributes', 'utf8')).toMatch(/^scripts\/ops\/guard-tests\.txt merge=union$/m);
    // Two branches add a line at the same spot: the merge keeps both, with no conflict.
    const dir = mkdtempSync(join(tmpdir(), 'guard-union-'));
    try {
      const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
      git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@example.invalid'); git('config', 'user.name', 't');
      writeFileSync(join(dir, '.gitattributes'), 'list.txt merge=union\n');
      writeFileSync(join(dir, 'list.txt'), 'a.test.ts\nz.test.ts\n');
      git('add', '.'); git('commit', '-qm', 'base');
      git('switch', '-qc', 'one'); writeFileSync(join(dir, 'list.txt'), 'a.test.ts\nm.test.ts\nz.test.ts\n'); git('commit', '-qam', 'one');
      git('switch', '-q', 'main'); writeFileSync(join(dir, 'list.txt'), 'a.test.ts\nn.test.ts\nz.test.ts\n'); git('commit', '-qam', 'two');
      git('merge', '-q', '--no-edit', 'one');
      expect(readFileSync(join(dir, 'list.txt'), 'utf8').split('\n').filter(Boolean).sort()).toEqual(['a.test.ts', 'm.test.ts', 'n.test.ts', 'z.test.ts']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('spots a guard from what it reads, not only its name', () => {
    const roots = new Set(['vercel.json', 'index.html']);
    expect(guardReason('src/a.test.ts', "const s = readFileSync('src/App.tsx', 'utf8');", roots)).toBe("reads src/App.tsx, which it doesn't import");
    expect(guardReason('src/a.test.ts', "readFileSync(join(import.meta.dirname, 'tools.ts'), 'utf8')", roots)).toBe("reads tools.ts, which it doesn't import");
    expect(guardReason('src/a.test.ts', "readFileSync('index.html', 'utf8')", roots)).toBe("reads index.html, which it doesn't import");
    expect(guardReason('src/a.test.ts', "execFileSync('git', ['ls-files']); readFileSync(f)", roots)).toBe('walks the repo');
    expect(guardReason('src/a.test.ts', "const m = await import(/* @vite-ignore */ '../w/' + 'index');", roots)).toBe('imports code by a path built at run time');
  });

  it('leaves off a test whose reads are all of files it imports, which `vitest related` finds', () => {
    // A real test: it imports mcp/answerNotes.ts and reads that same file as text.
    const f = 'mcp/answerNotes-4728.test.ts';
    expect(readFileSync(f, 'utf8')).toMatch(/readFileSync\('mcp\/answerNotes\.ts'/);
    expect(listReason(f, readFileSync(f, 'utf8'), new Set())).toBeNull();
    // A name alone makes no guard: with no reads, `related` finds it from its imports.
    expect(listReason('src/fooGuard.test.ts', "import { x } from '../x';", new Set())).toBeNull();
    // A read built at run time can't be checked, so the test may stay listed.
    expect(listReason('src/a.test.ts', "const read = (f: string) => readFileSync(f, 'utf8');", new Set())).toBe('reads paths built at run time');
  });

  it('leaves alone tests that only import code or read fixtures and configs', () => {
    const roots = new Set<string>();
    expect(guardReason('src/a.test.ts', "import { x } from '../x.ts';\nvi.mock('../y.js');", roots)).toBeNull();
    expect(guardReason('p/a.test.ts', "readFileSync(join(import.meta.dirname, 'fixtures/feed.txt'))\nimport a from './a.ts';", roots)).toBeNull();
    expect(guardReason('p/a.test.ts', "readFileSync('../../config/agencies/ttc.json', 'utf8')", roots)).toBeNull();
  });
});
