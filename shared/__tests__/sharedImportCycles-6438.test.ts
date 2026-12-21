import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-6438: shared/'s route card modules once imported one another in a 17-file loop (the map's filters and the route lists
// re-entered the card's model). What is left is the one loop Atlas means to have: the route card's Shared stretch row reads
// its stops through the stop card's own reader (sharedStretchStops → stopRoutes, never a copy), and the stop card reads the
// route card (routeCardNoNumberWords, routeCardSharedStretchEdge). Any new loop, or a larger one, fails here.
const root = join(__dirname, '..');
const ALLOWED = [['routeCardModel.ts', 'routeCardNotices.ts', 'routeCardRows.ts', 'sharedStretchStops.ts', 'stopRoutes.ts']];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === '__tests__' || name === 'node_modules' ? [] : files(p);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts') ? [p] : [];
  });
}

/** Each module's runtime imports and re-exports inside shared/ (type-only ones are erased, so they make no loop). */
function graph(): Map<string, string[]> {
  const g = new Map<string, string[]>();
  for (const p of files(root)) {
    const src = readFileSync(p, 'utf8');
    const deps: string[] = [];
    for (const m of src.matchAll(/(?:^|\n)\s*(?:import|export)\s+(type\s+)?[^;]*?from\s+'(\.[^']+)'/g)) {
      if (m[1]) continue;
      const base = normalize(join(dirname(p), m[2]));
      const hit = [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts')].find(existsSync);
      if (hit) deps.push(hit);
    }
    g.set(p, deps);
  }
  return g;
}

/** The loops: strongly connected groups of more than one module (Tarjan). */
function loops(g: Map<string, string[]>): string[][] {
  const index = new Map<string, number>(), low = new Map<string, number>(), stack: string[] = [], on = new Set<string>(), out: string[][] = [];
  let n = 0;
  const visit = (v: string) => {
    index.set(v, n); low.set(v, n); n++; stack.push(v); on.add(v);
    for (const w of g.get(v) ?? []) {
      if (!index.has(w)) { visit(w); low.set(v, Math.min(low.get(v)!, low.get(w)!)); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
    }
    if (low.get(v) === index.get(v)) {
      const group: string[] = [];
      let w: string;
      do { w = stack.pop()!; on.delete(w); group.push(w); } while (w !== v);
      if (group.length > 1) out.push(group.map(x => relative(root, x)).sort());
    }
  };
  for (const v of g.keys()) if (!index.has(v)) visit(v);
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}

describe("shared/ has no import loop but the route card's and stop card's own (CIV-6438)", () => {
  it('finds only the allowed loop', () => {
    expect(loops(graph())).toEqual(ALLOWED);
  });
});
