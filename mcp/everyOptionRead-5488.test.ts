/**
 * CIV-5488: every option a tool's definition accepts is read by the tool, or named in the answer as not used. The tools and
 * their options come from TOOLS; each handler's source is read, with the helpers it hands the call's arguments to.
 *
 * What it can't see, for every tool alike: an option the handler reads on one path and drops on another (list_agencies'
 * include_parts with history, before this). Each such case needs its own test (skippedArguments-5488.test.ts).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TOOLS } from './tools';
import { argumentConflicts } from './argumentCheck';

const SOURCES = readdirSync(import.meta.dirname).filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts')).map(f => readFileSync(join(import.meta.dirname, f), 'utf8'));
/** The question and its ID are asked of every tool and used only by the hosted server's log. */
const LOGGED_ONLY = ['question', 'question_id'];
/** Tools this reading can't follow, each with why. */
const NOT_COVERED: Record<string, string> = {};

/** A tool's handler as written: from its own line to the next handler or the map's end. */
function handlerBlock(name: string): string | null {
  for (const src of SOURCES) {
    const at = src.search(new RegExp(`^  ${name}: (?:async )?\\(`, 'm'));
    if (at < 0) continue;
    const rest = src.slice(at);
    const end = rest.slice(1).search(/^(?: {2}[a-z_]+: (?:async )?\(|\};)/m);
    return end < 0 ? rest : rest.slice(0, end + 1);
  }
  return null;
}

/** A top-level function that takes the call's arguments as `args`, as written; null for any other name. */
function helperTakingArgs(name: string): string | null {
  for (const src of SOURCES) {
    const at = src.search(new RegExp(`^(?:export )?(?:(?:async )?function ${name}\\b|const ${name} = )`, 'm'));
    if (at < 0) continue;
    const rest = src.slice(at), end = rest.search(/^\}\)?;?$/m);
    const block = end < 0 ? rest : rest.slice(0, end);
    return /\bargs: Args\b/.test(block) ? block : null;
  }
  return null;
}

/** A handler with every helper it can hand `args` to, and theirs. */
function reached(block: string, seen = new Set<string>()): string {
  if (!/\bargs\b(?![.:])/.test(block)) return block;
  let out = block;
  for (const [, name] of block.matchAll(/\b([A-Za-z_]\w*)\(/g)) {
    if (seen.has(name)) continue;
    seen.add(name);
    const helper = helperTakingArgs(name);
    if (helper) out += reached(helper, seen);
  }
  return out;
}

/** Whether a handler reads an option: taken apart in its signature and then used, or read off `args`. */
function reads(block: string, option: string): boolean {
  const taken = block.match(/^ {2}\w+: (?:async )?\(\{([^}]*)\}/);
  if (taken) {
    const entry = taken[1].split(',').map(x => x.split(':').map(y => y.trim())).find(([key]) => key === option);
    if (!entry) return false;
    return new RegExp(`\\b${entry[1] ?? entry[0]}\\b`).test(block.slice(taken[0].length));
  }
  return new RegExp(`\\bargs\\.${option}\\b`).test(reached(block));
}

describe('every option a tool accepts is read, or named as not used', () => {
  for (const t of TOOLS) {
    if (NOT_COVERED[t.name]) continue;
    it(t.name, () => {
      const block = handlerBlock(t.name);
      expect(block, `no handler found for ${t.name}`).not.toBeNull();
      const options = Object.keys((t.inputSchema as { properties?: Record<string, unknown> }).properties ?? {}).filter(o => !LOGGED_ONLY.includes(o));
      expect(options.filter(o => !reads(block!, o) && !argumentConflicts(t.name, { [o]: 'x' }).length)).toEqual([]);
    });
  }

  it('fails for an option nothing reads', () => {
    expect(reads(handlerBlock('stop_now')!, 'nope')).toBe(false);
    expect(reads(handlerBlock('trip_time')!, 'nope')).toBe(false);
    expect(reads("  x: async ({ agency, day }) => {\n    return agency;\n", 'day')).toBe(false);
  });
  it('follows an option into the helpers the arguments are handed to', () => {
    expect(reads(handlerBlock('trip_time')!, 'also_agencies')).toBe(true);
    expect(reads(handlerBlock('route_standards')!, 'limit')).toBe(true);
  });
});
