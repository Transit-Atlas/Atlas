/**
 * Guard: Vercel deploys skip every file matched by .vercelignore, so a build-time
 * import of an ignored file fails the deploy (e.g. #666 added
 * scripts/agencyIndexGeneration.ts, imported by the prebuild catalog script, while
 * scripts/* was ignored). Walk the relative-import graph from the build entry
 * points and assert none of it is excluded from the upload.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importGraph } from './importGraph';

const ROOT = resolve(__dirname, '..');

function npmScriptFiles(name: string, scripts: Record<string, string>, seen = new Set<string>()): string[] {
  if (seen.has(name) || !scripts[name]) return [];
  seen.add(name);
  const cmd = scripts[name];
  const files = [...cmd.matchAll(/(?:^|\s)((?:scripts|pipeline|shared|api)\/[\w./-]+\.(?:ts|mjs|js))/g)].map(m => m[1]);
  for (const m of cmd.matchAll(/npm run ([\w:-]+)/g)) files.push(...npmScriptFiles(m[1], scripts, seen));
  return files;
}

/** Every .ts/.tsx file under the dirs `tsc` (tsconfig.json "include") type-checks, test files included. */
function tscFiles(): string[] {
  const { include } = JSON.parse(readFileSync(resolve(ROOT, 'tsconfig.json'), 'utf8')) as { include: string[] };
  return include.flatMap(dir => (readdirSync(resolve(ROOT, dir), { recursive: true }) as string[])
    .filter(f => /\.tsx?$/.test(f))
    .map(f => `${dir}/${f}`));
}

describe('.vercelignore', () => {
  it('does not exclude any file the Vercel build imports', () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    const entries = [
      ...npmScriptFiles('prebuild', pkg.scripts),
      ...npmScriptFiles('build', pkg.scripts),
      // vercel.json's buildCommand (CIV-5884: it rebuilds History's agency list before vite).
      ...npmScriptFiles('build:vercel', pkg.scripts),
      ...npmScriptFiles('postbuild', pkg.scripts),
      'vite.config.ts',
      // `npm run build` starts with `tsc`, which type-checks tests too (#1301 broke deploys this way).
      ...tscFiles(),
      ...readdirSync(resolve(ROOT, 'api')).filter(f => /\.ts$/.test(f) && !f.endsWith('.test.ts')).map(f => `api/${f}`),
    ];
    expect(entries).toContain('scripts/build-agency-catalog.ts');

    const graph = importGraph(ROOT, entries);
    const ignored = execFileSync(
      'git',
      ['ls-files', '--cached', '--others', '--ignored', '--exclude-from=.vercelignore', '--', ...graph],
      { cwd: ROOT, encoding: 'utf8' },
    ).split('\n').filter(Boolean);

    expect(ignored).toEqual([]);
  });
});
