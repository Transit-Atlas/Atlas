import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The short-turn ratio was typed twice (shape-selection and History). It lives once, in shared/rules/limits.ts.
const files = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const path = join(dir, name);
  if (name === 'node_modules' || name === '__tests__') return [];
  return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : [];
});

describe('the short-turn length ratio has one home', () => {
  it('only shared/rules/limits.ts defines it', () => {
    const defining = [...files('pipeline'), ...files('shared')]
      .filter(f => /\bSHORT_TURN_LEN_RATIO\s*=/.test(readFileSync(f, 'utf8')));
    expect(defining).toEqual(['shared/rules/limits.ts']);
  });
  it('the map and History both import it from there', () => {
    for (const f of ['pipeline/shape-selection.ts', 'pipeline/historyShapes.ts']) {
      expect(readFileSync(f, 'utf8')).toMatch(/import \{[^}]*\bSHORT_TURN_LEN_RATIO\b[^}]*\} from '\.\.\/shared\/rules\/limits\.js'/);
    }
  });
});
