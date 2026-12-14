/**
 * CIV-5504: coverage-grid.yml failed for every US state after CIV-5349 removed tigerBlocksUrl as unused, because the
 * workflow imports it inline. Every name the workflow's inline scripts import from the coverage-grid sources must exist.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();

describe('coverage-grid.yml imports only names its sources export (CIV-5504)', () => {
  const wf = readFileSync(join(ROOT, '.github/workflows/coverage-grid.yml'), 'utf8');
  const imports = [...wf.matchAll(/const \{([^}]+)\} = await import\('\.\/src\/([\w.]+)'\)/g)];
  it('finds the inline imports', () => { expect(imports.length).toBeGreaterThan(0); });
  for (const [, names, file] of imports) {
    const src = readFileSync(join(ROOT, 'scripts/research/coverage-grid/src', file), 'utf8');
    for (const name of names.split(',').map(n => n.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
      it(`${file} exports ${name}`, () => { expect(src).toMatch(new RegExp(`export (?:const|function|async function) ${name}\\b`)); });
    }
  }
});
