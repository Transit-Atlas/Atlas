/** The files a set of entry files loads, by following relative imports. For the guard tests that ask what a build or a Worker holds. */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

function resolveImport(fromFile: string, spec: string): string | null {
  const base = resolve(dirname(fromFile), spec);
  const candidates = [base, base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'), `${base}.ts`, `${base}.tsx`, `${base}/index.ts`];
  return candidates.find(c => existsSync(c) && !c.endsWith('/')) ?? null;
}

/** `types: false` leaves out `import type` and `export type` lines, which a bundle never holds. */
export function importGraph(root: string, entries: string[], { types = true }: { types?: boolean } = {}): string[] {
  const seen = new Set<string>();
  const stack = entries.map(e => resolve(root, e));
  while (stack.length) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(ts|tsx|mjs|js)$/.test(file)) continue;
    const src = types ? readFileSync(file, 'utf8') : readFileSync(file, 'utf8').replace(/^\s*(?:import|export)\s+type\s[^;]*;/gm, '');
    for (const m of src.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const target = resolveImport(file, m[1]);
      if (target) stack.push(target);
    }
  }
  return [...seen].map(f => relative(root, f));
}
