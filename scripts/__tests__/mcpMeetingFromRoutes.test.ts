import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PERIOD_KEYS } from '../../shared/rules/periods';
import type { PeriodFigure, RouteSummary } from '../../shared/mcpStore';
import { figurePasses, leftOutByRule, meetingFromRoutes } from '../../mcp/atlasData/routes';

// routesMeeting and entryRoutesMeeting built their answer from a copied block; both now call meetingFromRoutes.
// The old block, kept here word for word, must give exactly the same answer.
function oldBlock(all: RouteSummary[], period: (typeof PERIOD_KEYS)[number], every: number) {
  const figures = all.map(r => ({ route: r.name, longName: r.longName, mode: r.mode, ...r.figures[period] }));
  const running = figures.filter(f => f.waitMinutes != null);
  // CIV-5196 (#1538): the one intended change since: only a running route can meet the bar (no share over 100%).
  const meeting = running.filter(f => figurePasses(f, every)).sort((a, b) => (a.waitMinutes ?? a.filter?.wait ?? 0) - (b.waitMinutes ?? b.filter?.wait ?? 0));
  return { routesOnDay: all.length, routesRunningInPeriod: running.length, meeting, leftOut: figures.filter(f => leftOutByRule(f, every)) };
}

function routes(seed: number, n: number): RouteSummary[] {
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const waits = [null, 5, 8, 10, 12, 15, 18, 20, 25, 30, 45, 60, 90];
  return Array.from({ length: n }, (_, i) => {
    const figures = {} as Record<string, PeriodFigure>;
    for (const p of PERIOD_KEYS) {
      const wait = waits[Math.floor(rand() * waits.length)];
      const r = rand();
      const filter = r < 0.4 ? undefined : { wait: r < 0.5 ? null : (wait ?? 0) + Math.floor(rand() * 10), breaks: Math.floor(rand() * 3) };
      figures[p] = { period: p, hours: '', waitMinutes: wait, shown: '', ...(filter ? { filter } : {}) } as PeriodFigure;
    }
    return { key: `r${i}`, name: String(i), shortName: String(i), longName: i % 3 ? `Long ${i}` : null, mode: i % 4 ? 'bus' : 'rail', routeIds: [String(i)], figures, span: null, bounds: null } as unknown as RouteSummary;
  });
}

describe('meetingFromRoutes', () => {
  it('gives exactly the old answer for every period and threshold', () => {
    for (let s = 1; s <= 40; s++) {
      const all = routes(s, 30);
      for (const period of PERIOD_KEYS) for (const every of [10, 15, 20, 30, 60]) {
        const { best: _best, someTripsOnly: _some, partOfPeriod: _part, slower: _slower, ...rest } = meetingFromRoutes(all, period, every);
        expect(rest).toEqual(oldBlock(all, period, every));
      }
    }
  });

  it('names the most frequent running route(s), ties included, for an answer where none meets (CIV-4325, #2218)', () => {
    for (let s = 1; s <= 40; s++) {
      const all = routes(s, 30);
      for (const period of PERIOD_KEYS) {
        const { best } = meetingFromRoutes(all, period, 5);
        const waits = all.map(r => r.figures[period].waitMinutes).filter((w): w is number => w != null);
        if (!waits.length) { expect(best).toEqual([]); continue; }
        expect(best.length).toBe(waits.filter(w => w === Math.min(...waits)).length);
        for (const b of best) expect(b.waitMinutes).toBe(Math.min(...waits));
      }
    }
  });

  it('is the only place the meeting block is written (guard)', () => {
    const root = join(__dirname, '../..');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === '__tests__' || name.startsWith('.')) continue;
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|mts|mjs)$/.test(name) && !/\.test\.ts$/.test(name)) files.push(path);
      }
    };
    for (const d of ['mcp', 'scripts', 'workers', 'shared']) walk(join(root, d));
    const copy = /\.filter\(\s*f\s*=>\s*figurePasses\(f,\s*every\)(?:\s*&&\s*!partly\.includes\(f\))?\)\.sort\(|leftOut:\s*figures\.filter\(\s*f\s*=>\s*leftOutByRule\(/;
    const hits = files.filter(f => copy.test(readFileSync(f, 'utf8'))).map(f => relative(root, f));
    expect(hits).toEqual(['mcp/atlasData/routes.ts']);
    const text = readFileSync(join(root, 'mcp/atlasData/routes.ts'), 'utf8');
    expect(text.match(/figurePasses\(f, every\) && !partly\.includes\(f\)\)\.sort\(/g)?.length).toBe(1);
  });
});
