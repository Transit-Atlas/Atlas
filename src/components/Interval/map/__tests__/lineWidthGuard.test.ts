import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROUTE_LINE_WIDTH_STOPS, SELECTED_ROUTE_HALO_WIDTH_PX, SELECTED_ROUTE_WIDTH_PX, pageLineHaloWidth, pageLineOffset, pageLineWidth } from '../routeStyle';

/**
 * CIV-2057 (Ryan: "Why do the lines still look so thick here"; #1661 fixed Live's): every map draws its lines at widths from
 * routeStyle.ts, so Studio's, the main map's and Live's lines can never drift apart again. Outside routeStyle.ts a MapLibre
 * `line-width` takes routeStyle's named widths and width helpers only: no number of its own, and no width constant or helper
 * from anywhere else. A local holding a width (a `const w = …` passed to line-width) is held to the same rule where it is set.
 * CIV-5735 (Ryan: "do we need to refactor the thing to decide the line thickness bc this seems like a recurring issue"):
 * routeStyle.ts is the only file that names `line-width` or `line-offset`; every other file sets a width through its
 * lineWidthPaint, setLineWidth and setRouteLayerWidth, and those calls' widths follow the rule above.
 */
const ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..');
const STYLE_FILE = 'src/components/Interval/map/routeStyle.ts';
const walk = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return n === '__tests__' || n === 'node_modules' ? [] : walk(p);
  return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [relative(ROOT, p)] : [];
});
const FILES = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'shared'))].filter(f => f !== STYLE_FILE);

/** The expression after `start`, up to the comma, `)` or `}` that ends it at its own depth. */
function expressionAt(text: string, start: number): string {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { if (depth === 0) return text.slice(start, i); depth--; }
    else if ((c === ',' || c === ';') && depth === 0) return text.slice(start, i);
  }
  return text.slice(start);
}

/** Names this file imports from routeStyle. */
function styleImports(text: string): Set<string> {
  const names = new Set<string>();
  for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"][^'"]*\/routeStyle['"]/g)) {
    for (const part of m[1].split(',')) { const name = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop(); if (name) names.add(name); }
  }
  return names;
}

const NUMBER = /(?<![\w$.])\d+(?:\.\d+)?(?![\w$])/;
const IGNORED = new Set(['as', 'any', 'unknown', 'number', 'null', 'undefined', 'true', 'false', 'const']);

/** The text from `open` (an opening bracket) to its closing one, without them. */
function inside(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if ('([{'.includes(text[i])) depth++;
    else if (')]}'.includes(text[i]) && --depth === 0) return text.slice(open + 1, i);
  }
  return text.slice(open + 1);
}

/** The branches of a top-level `a ? b : c` (the condition is not a width), else the expression itself. */
function branches(expr: string): string {
  let depth = 0;
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === '?' && depth === 0 && expr[i + 1] !== '.' && expr[i + 1] !== '?') return expr.slice(i + 1);
  }
  return expr;
}

/**
 * What is wrong with a width expression in this file, or null. A routeStyle helper's arguments are what it matches, not
 * widths; any other call (a zoom interpolation) must take its widths from routeStyle. `seen` stops a local that refers to itself.
 */
function problem(expr: string, text: string, imports: Set<string>, seen = new Set<string>()): string | null {
  let bare = branches(expr.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""'));
  // Drop the arguments of routeStyle helpers, and check other calls' arguments for a routeStyle width.
  for (let m; (m = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/.exec(bare));) {
    const open = m.index + m[0].length - 1;
    const args = inside(bare, open);
    if (!imports.has(m[1])) {
      if (NUMBER.test(args)) return `a number of its own in ${m[1]}(…)`;
      if (![...imports].some(name => new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(args))) return `${m[1]}(…), which is not from routeStyle.ts`;
      const inner = problem(args, text, imports, seen);
      if (inner) return inner;
    }
    bare = bare.slice(0, m.index) + 'STYLE_CALL' + bare.slice(open + args.length + 2);
  }
  if (NUMBER.test(bare)) return `a number of its own (${expr.trim().replace(/\s+/g, ' ').slice(0, 80)})`;
  for (const m of bare.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)/g)) {
    const name = m[1];
    if (IGNORED.has(name) || imports.has(name) || name === 'STYLE_CALL') continue;
    if (/^[A-Z][A-Z0-9_]+$/.test(name)) return `${name}, which is not from routeStyle.ts`;
    // A local: each place it is set must follow the same rule (a destructured or passed-in value has none here).
    if (seen.has(name)) continue;
    seen.add(name);
    for (const set of text.matchAll(new RegExp(`(?<![\\w$.])${name}\\s*=(?![=>])`, 'g'))) {
      const found = problem(expressionAt(text, set.index! + set[0].length), text, imports, seen);
      if (found) return `${name} is set from ${found}`;
    }
  }
  return null;
}

/** Top-level arguments of a call's argument text. */
function splitArgs(args: string): string[] {
  const out: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < args.length; i++) {
    const c = args[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ',' && depth === 0) { out.push(args.slice(start, i)); start = i + 1; }
  }
  if (args.slice(start).trim()) out.push(args.slice(start));
  return out;
}

/** CIV-5735: the widths a file sets: lineWidthPaint's arguments, setLineWidth's third and setRouteLayerWidth's second. */
const WIDTH_SETTERS: Record<string, (args: string[]) => string[]> = {
  lineWidthPaint: a => a,
  setLineWidth: a => a.slice(2, 3),
  setRouteLayerWidth: a => a.slice(1, 2),
};
function widthsSet(text: string): Array<{ expr: string; at: number }> {
  return [...text.matchAll(/(?<![\w$])(?<![^.]\.)(lineWidthPaint|setLineWidth|setRouteLayerWidth)\s*\(/g)].flatMap(m => {
    if (/function\s+$/.test(text.slice(0, m.index))) return [];
    const open = m.index! + m[0].length - 1;
    return WIDTH_SETTERS[m[1]](splitArgs(inside(text, open))).map(expr => ({ expr, at: m.index! }));
  });
}
const lineOf = (text: string, at: number) => text.slice(0, at).split('\n').length;

describe('every map line width comes from routeStyle.ts (CIV-2057, CIV-5735)', () => {
  it('names line-width and line-offset only in routeStyle.ts', () => {
    const found = FILES.filter(f => /['"]line-(width|offset)['"]/.test(readFileSync(join(ROOT, f), 'utf8')));
    expect(found).toEqual([]);
  });

  it('sets every line width outside routeStyle.ts from routeStyle, with no number or width of its own', () => {
    // The setters are really found (a spread lineWidthPaint included), so this check is never empty.
    expect(FILES.flatMap(f => widthsSet(readFileSync(join(ROOT, f), 'utf8'))).length).toBeGreaterThan(30);
    const found = FILES.flatMap(f => {
      const text = readFileSync(join(ROOT, f), 'utf8');
      const imports = styleImports(text);
      return widthsSet(text).flatMap(({ expr, at }) => {
        const why = problem(expr, text, imports);
        return why ? [`${f}:${lineOf(text, at)}: a line width uses ${why}`] : [];
      });
    });
    expect(found).toEqual([]);
  });

  it('catches a number, an outside constant and a local set from a number', () => {
    const check = (src: string) => widthsSet(src).map(({ expr }) => problem(expr, src, styleImports(src)));
    expect(check(`paint: { ...lineWidthPaint(3.5) }`)[0]).toMatch(/number/);
    expect(check(`paint: { ...lineWidthPaint(['interpolate', ['linear'], ['zoom'], 8, 2]) }`)[0]).toMatch(/number/);
    expect(check(`const OWN_WIDTH = 3; paint: { ...lineWidthPaint(OWN_WIDTH) }`)[0]).toMatch(/OWN_WIDTH/);
    expect(check(`let w = 2; setLineWidth(map, id, w);`)[0]).toMatch(/w is set from a number/);
    expect(check(`setRouteLayerWidth(map, 4);`)[0]).toMatch(/number/);
    expect(check(`const zoomed = (a, b) => [a, b]; paint: { ...lineWidthPaint(zoomed(2, 3)) }`)[0]).toMatch(/number of its own in zoomed/);
    expect(check(`import { ROUTE_HIT_WIDTH_PX } from './routeStyle';\npaint: { ...lineWidthPaint(ROUTE_HIT_WIDTH_PX), 'line-opacity': 0 }`)[0]).toBeNull();
  });
});

/**
 * CIV-5717 (Ryan: "Why are these route lines so thick?"): Studio's page layer drew every network line at the picked route's
 * width with its halo. A page map (PageMapLayer, Studio's pages) takes its line widths from the page-line helpers, which
 * keep the picked width and halo for the picked line alone; the picked width or halo set straight on a layer fails here.
 */
const PAGE_FILES = FILES.filter(f => f.endsWith('/PageMapLayer.tsx') || f.startsWith('src/apps/studio/'));
const PICKED_ONLY = /(?<![\w$])(SELECTED_ROUTE_WIDTH_PX|SELECTED_ROUTE_HALO_WIDTH_PX|SELECTED_ROUTE_WIDTH_BY_ZOOM)(?![\w$])/;

describe('a page map draws network lines at the network width (CIV-5717)', () => {
  it('sets no line-width on a page layer from the picked width or halo alone', () => {
    expect(PAGE_FILES.some(f => f.endsWith('/PageMapLayer.tsx'))).toBe(true);
    const found = PAGE_FILES.flatMap(f => {
      const text = readFileSync(join(ROOT, f), 'utf8');
      return widthsSet(text).flatMap(({ expr, at }) => {
        // A local's value is checked where it is set.
        const local = /^\s*([a-z][\w$]*)\s*$/.exec(expr)?.[1];
        const set = local ? [...text.matchAll(new RegExp(`(?<![\\w$.])${local}\\s*=(?![=>])`, 'g'))].map(s => expressionAt(text, s.index! + s[0].length)) : [];
        return [expr, ...set].some(e => PICKED_ONLY.test(e)) ? [`${f}:${lineOf(text, at)}`] : [];
      });
    });
    expect(found).toEqual([]);
  });

  it('draws the picked line at the picked width with its halo, a network line at the route width with none', () => {
    const at = (expr: unknown[], picked: boolean, dimmed = false) => {
      // Each zoom stop's case: ['case', picked, px, faded, px, base].
      const stops = expr.slice(3) as unknown[];
      return stops.filter((_, i) => i % 2 === 1).map(c => { const k = c as unknown[]; return picked ? k[2] : dimmed ? k[4] : k[5]; });
    };
    const w = pageLineWidth('P', 'D');
    expect(at(w, true).every(px => px === SELECTED_ROUTE_WIDTH_PX)).toBe(true);
    expect(at(w, false)).toEqual(ROUTE_LINE_WIDTH_STOPS.filter((_, i) => i % 2 === 1));
    expect(at(w, false, true).every(px => (px as number) < SELECTED_ROUTE_WIDTH_PX)).toBe(true);
    expect(pageLineHaloWidth('P')).toEqual(['case', 'P', SELECTED_ROUTE_HALO_WIDTH_PX, 0]);
  });
});

/**
 * CIV-5735 (Ryan, Halifax on Studio Live with nothing picked: "why are some lines here thicker and others not when i havent
 * clicekd any"; then "It should not be twice as wide if i havent clicked into any route to slect it"): an unpicked route's
 * two directions drew side by side, so a street both run on read twice as wide. Every unpicked page line is one line at
 * the route width: no halo and no side-by-side offset; the picked route alone keeps its directions apart.
 */
describe('every unpicked line on a page map draws at one width (CIV-5735)', () => {
  it('gives an unpicked line no offset and no halo, the picked one its own offset and halo', () => {
    expect(pageLineOffset(['get', 'off'], 'P')).toEqual(['case', 'P', ['get', 'off'], 0]);
    expect(pageLineHaloWidth('P')).toEqual(['case', 'P', SELECTED_ROUTE_HALO_WIDTH_PX, 0]);
    const unpicked = (pageLineWidth('P', 'D').slice(3) as unknown[]).filter((_, i) => i % 2 === 1).map(c => (c as unknown[])[5]);
    expect(unpicked).toEqual(ROUTE_LINE_WIDTH_STOPS.filter((_, i) => i % 2 === 1));
  });

  it('PageMapLayer offsets its segments only through pageLineOffset', () => {
    const text = readFileSync(join(ROOT, 'src/components/Interval/map/PageMapLayer.tsx'), 'utf8');
    expect(text).toMatch(/const lineOffset = pageLineOffset\(/);
    expect(widthsSet(text).filter(w => w.expr.includes('off')).every(w => w.expr.trim() === 'lineOffset')).toBe(true);
  });
});
