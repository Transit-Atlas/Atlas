// CIV-5074: the guard tests are a declared set, listed in scripts/ops/guard-tests.txt. A guard reads repo files as text
// (source, workflows, docs) or walks the repo, so `vitest related` never finds it from the files it checks. Worker checks
// (run-checks.sh and the cloud worker-check workflow) and every merge check run the whole list, so a branch meets each
// guard before it merges. Before this, the merge found guards with a name regex and missed cloudOnlyReaders and urlSchema.
//
// This test keeps the list honest: any test that looks like a guard must be on it, and every listed file must exist.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const LIST = 'scripts/ops/guard-tests.txt';

/** The listed paths: one per line; blank lines and # comments skipped. */
function readGuardList(text: string): string[] {
  return text.split('\n').map(l => l.replace(/#.*/, '').trim()).filter(Boolean);
}

// Named as a guard (the merge script's old pattern, kept so a guard named that way is never missed).
const GUARD_NAME = /(^|\/)[^/]*([Gg]uards?|rulesBoundary|[Pp]arity|Copies|Twins)[^/]*\.test\.tsx?$/;
// Reads files at all.
const READS = /\breadFileSync\b|\breadFile\b|\breaddirSync\b|\bglobSync\b|\?raw['"]|ls-files|git grep/;
// Walks the repo: git ls-files, a directory walk, or an only-shrinks baseline.
const WALKS = /ls-files|git grep|expectOnlyShrinks|withFileTypes|readdirSync[\s\S]*(isDirectory\(\)|recursive: true)/;
// A quoted path to a code, workflow or doc file. JSON is left out: tests that read an agency config or a fixture as input
// are not guards.
const CODE_PATH = /['"`]((?:\.{1,2}\/|[\w.-]+\/)*[\w-][\w.-]*\.(?:tsx?|mjs|cjs|jsx?|css|sh|ya?ml|html|toml|md))['"`]/g;
// Module specifiers (imports and mocks) name code too, but aren't reads.
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bvi\.(?:do)?[mM]ock\(\s*|importActual\s*(?:<[^>]*>)?\(\s*|require\(\s*|^import\s+)['"`][^'"`]+['"`]/gm;
const NOT_REPO = /fixtures?|golden|tmp|temp|snapshot/i;
const TOP_DIRS = /^(?:src|shared|scripts|pipeline|workers|api|local-api|config|docs|\.github|public|types)\//;

/** Why `path` (a test file holding `text`) looks like a guard, or null when it doesn't. */
function guardReason(path: string, text: string, rootFiles: ReadonlySet<string>): string | null {
  if (GUARD_NAME.test(path)) return 'named as a guard';
  if (!READS.test(text)) return null;
  if (WALKS.test(text)) return 'walks the repo';
  const relative = /import\.meta\.(?:dirname|url)|__dirname/.test(text);
  const paths = [...text.replace(SPECIFIER, '').matchAll(CODE_PATH)].map(m => m[1]).filter(p => !NOT_REPO.test(p)).filter(p =>
    TOP_DIRS.test(p) || /^\.{1,2}\//.test(p) || (!p.includes('/') && (rootFiles.has(p) || relative)));
  return paths.length ? `reads ${paths[0]}` : null;
}

describe('guard tests are a declared set (scripts/ops/guard-tests.txt)', () => {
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
    expect(guardReason('src/a.test.ts', "const s = readFileSync('src/App.tsx', 'utf8');", roots)).toBe('reads src/App.tsx');
    expect(guardReason('src/a.test.ts', "readFileSync(join(import.meta.dirname, 'tools.ts'), 'utf8')", roots)).toBe('reads tools.ts');
    expect(guardReason('src/a.test.ts', "readFileSync('index.html', 'utf8')", roots)).toBe('reads index.html');
    expect(guardReason('src/a.test.ts', "execFileSync('git', ['ls-files']); readFileSync(f)", roots)).toBe('walks the repo');
    expect(guardReason('src/fooGuard.test.ts', '', roots)).toBe('named as a guard');
  });

  it('leaves alone tests that only import code or read fixtures and configs', () => {
    const roots = new Set<string>();
    expect(guardReason('src/a.test.ts', "import { x } from '../x.ts';\nvi.mock('../y.js');", roots)).toBeNull();
    expect(guardReason('p/a.test.ts', "readFileSync(join(import.meta.dirname, 'fixtures/feed.txt'))\nimport a from './a.ts';", roots)).toBeNull();
    expect(guardReason('p/a.test.ts', "readFileSync('../../config/agencies/ttc.json', 'utf8')", roots)).toBeNull();
  });
});
