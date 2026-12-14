/**
 * CIV-5507 (Transit-Atlas/Atlas-Internal#1708): the arguments a handler reads and the arguments its tool's schema declares
 * are the same list. A read argument missing from the schema is reported "ignored" (argumentCheck.ts) or never learned by
 * callers; a schema argument no handler reads does nothing. Read as text: a handler is the block from `  name: ` to the
 * next handler, and it reads an argument by destructuring it in its signature, `const { a } = args`, `args.a` or `args['a']`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TOOLS } from './tools';

const dir = __dirname;
const FILES = ['tools', 'liveTools', 'speedTools', 'scheduleChangesTools', 'docsTools', 'tripTools', 'transferTools', 'historyTools', 'liveNowTools', 'onDemandTools', 'nightTools', 'coverageTools'];
const sources = [...FILES, 'toolHelpers'].map(f => readFileSync(join(dir, `${f}.ts`), 'utf8'));
/** Added to every tool by toolDefs.ts and read by the server before a handler runs, not by a handler. */
const SERVER_ARGS = new Set(['question', 'question_id']);

/** The text of one tool's handler: from its `  name: ` line to the next two-space-indented key or the closing `};`. */
function handlerText(name: string): string | null {
  for (const src of sources) {
    const lines = src.split('\n');
    const at = lines.findIndex(l => new RegExp(`^  ${name}: `).test(l));
    if (at < 0) continue;
    const end = lines.findIndex((l, i) => i > at && (/^  [A-Za-z_]+: /.test(l) || /^\};/.test(l)));
    return lines.slice(at, end < 0 ? undefined : end).join('\n');
  }
  return null;
}

/** The text of a top-level helper function or const (`function name(`, `const name = `), up to the next top-level line. */
function helperText(name: string): string | null {
  for (const src of sources) {
    const lines = src.split('\n');
    const at = lines.findIndex(l => new RegExp(`^(?:export )?(?:async )?(?:function ${name}\\b|const ${name}\\b)`).test(l));
    if (at < 0) continue;
    const end = lines.findIndex((l, i) => i > at && /^\S/.test(l) && !/^[})\]]/.test(l));
    return lines.slice(at, end < 0 ? undefined : end).join('\n');
  }
  return null;
}

/** The handler's own reads plus those of any helper it hands the whole `args` to (window(args), pageOf(args), withAlso(a, args)). */
function argsReadThrough(text: string, seen = new Set<string>()): Set<string> {
  const out = argsRead(text);
  for (const m of text.matchAll(/\b([A-Za-z_]+)\([^\n]*\bargs\b/g)) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    const body = helperText(m[1]);
    if (body) for (const x of argsReadThrough(body, seen)) out.add(x);
  }
  return out;
}

/** Argument names a handler's text reads. */
function argsRead(text: string): Set<string> {
  const out = new Set<string>();
  const sig = text.match(/^\s*[A-Za-z_]+:\s*(?:async\s*)?\(\s*\{([^}]*)\}/);
  if (sig) for (const part of sig[1].split(',')) { const k = part.trim().split(/[:=]/)[0].trim(); if (k) out.add(k); }
  for (const m of text.matchAll(/const\s*\{([^}]*)\}\s*=\s*args\b/g)) for (const part of m[1].split(',')) { const k = part.trim().split(/[:=]/)[0].trim(); if (k) out.add(k); }
  for (const m of text.matchAll(/\bargs\??\.([A-Za-z_]+)/g)) out.add(m[1]);
  for (const m of text.matchAll(/\bargs\??\.?\[\s*['"]([A-Za-z_]+)['"]\s*\]/g)) out.add(m[1]);
  return out;
}

describe('CIV-5507: handler arguments and tool schemas agree', () => {
  for (const tool of TOOLS) {
    const text = handlerText(tool.name);
    if (!text) continue; // a tool with no handler in these files (the hosted Worker's own) is checked by its own tests
    const declared = new Set(Object.keys((tool.inputSchema as { properties?: object } | undefined)?.properties ?? {}));
    const read = argsReadThrough(text);
    it(`${tool.name}: every argument it reads is in its schema`, () => {
      expect([...read].filter(a => !declared.has(a) && !SERVER_ARGS.has(a))).toEqual([]);
    });
    it(`${tool.name}: every schema argument is read by its handler`, () => {
      expect([...declared].filter(a => !read.has(a) && !SERVER_ARGS.has(a))).toEqual([]);
    });
  }
  it('finds a handler for most tools (the scan is not silently empty)', () => {
    expect(TOOLS.filter(t => handlerText(t.name)).length).toBeGreaterThan(TOOLS.length - 6);
  });
});
