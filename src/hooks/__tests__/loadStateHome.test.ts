import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');

// The loading/error/ready words in any order, as a type union. A retyped copy in any
// word order (not just the order loadState.ts uses) is the fault this guard exists for.
const hasLoadUnion = (text: string): boolean => {
  const union = /'(loading|ready|error)'\s*\|\s*'(loading|ready|error)'\s*\|\s*'(loading|ready|error)'/g;
  return [...text.matchAll(union)].some(m => new Set(m.slice(1)).size === 3);
};

const hasLoadPair = (text: string): boolean => {
  const pair = /'(loading|error)'\s*\|\s*'(loading|error)'/g;
  return [...text.matchAll(pair)].some(m => m[1] !== m[2]);
};

// Several page-load readers retyped the loading/error/ready words (copies item 4). The shared
// words live in loadState.ts; these readers must use them instead of retyping. Live and
// on-demand loading keep their own shapes, so they are not scanned here.
describe('the page-load words have one home', () => {
  it('the union check catches the three words in any order, and nothing less', () => {
    const words = ['loading', 'ready', 'error'];
    const perms = words.flatMap((a, i) => words.flatMap((b, j) => (i === j ? [] : words.filter((_, k) => k !== i && k !== j).map(c => [a, b, c]))));
    for (const p of perms) expect(hasLoadUnion(`useState<${p.map(w => `'${w}'`).join(' | ')}>`), p.join(' | ')).toBe(true);
    expect(hasLoadUnion("'loading' | 'loading' | 'error'")).toBe(false);
    expect(hasLoadUnion("'loading' | 'error'")).toBe(false);
    expect(hasLoadUnion("state === 'loading'")).toBe(false);
    expect(hasLoadPair("'error' | 'loading'")).toBe(true);
    expect(hasLoadPair("'loading' | 'loading'")).toBe(false);
  });

  it('loadState.ts defines LoadStatus and LoadState, with no reason to lean on', () => {
    const home = read('../loadState.ts');
    expect(home).toContain('export type LoadStatus');
    expect(home).toContain('export type LoadState<T>');
    expect(home).not.toContain('reason');
  });

  it('useFetchJson uses the shared LoadState and keeps no JsonLoad of its own', () => {
    const hook = read('../useFetchJson.ts');
    expect(hook).toContain("from './loadState.ts'");
    expect(hook).not.toContain('type JsonLoad');
  });

  it('useAgencies names its status through the shared LoadStatus', () => {
    const hook = read('../useAgencies.ts');
    expect(hook).toContain("from './loadState.ts'");
    expect(hasLoadUnion(hook)).toBe(false);
  });

  it('App types its catalog load with AgenciesLoadState, not a retyped union', () => {
    const app = read('../../App.tsx');
    expect(app).toContain("from './hooks/useAgencies.ts'");
    expect(hasLoadUnion(app)).toBe(false);
  });

  it('PageLoadState takes the shared status words, not a retyped pair', () => {
    const page = read('../../components/ui/PageLoadState.tsx');
    expect(page).toContain("from '../../hooks/loadState.ts'");
    expect(hasLoadPair(page)).toBe(false);
  });

  it('McpExternalQuestions types its read with the shared LoadStatus', () => {
    const page = read('../../pages/mcp/McpExternalQuestions.tsx');
    expect(page).toContain("from '../../hooks/loadState.ts'");
    expect(hasLoadUnion(page)).toBe(false);
  });

  it('no MCP page retypes the load union', () => {
    const dir = resolve(__dirname, '../../pages/mcp');
    for (const f of readdirSync(dir).filter(f => /\.(ts|tsx)$/.test(f))) {
      expect(hasLoadUnion(readFileSync(resolve(dir, f), 'utf8')), f).toBe(false);
    }
  });
});
