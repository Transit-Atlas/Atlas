import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { MCP_PRODUCT_NAME, MCP_SERVER_TITLE, PAGE_NAMES, PRODUCT_NAMES } from '../../../shared/pageNames';
import { SERVER_TITLE } from '../../../mcp/rpc';

/*
 * CIV-5147 (Ryan, 2026-12-11: "1 then refactor the names maybe"): every product name (Atlas Live, Atlas Studio, Atlas MCP)
 * comes from shared/pageNames.ts. This fails on a hand-typed name in any string, template piece or JSX text the site, the
 * MCP or the hosted Worker can show. Code comments and credentials file names on disk are not shown, so they don't count.
 */
const HAND_TYPED = /Atlas (Live|Studio|MCP)\b/;
const ROOT = resolve(__dirname, '../../..');
const DIRS = ['src', 'shared', 'mcp', 'workers', 'api'];
const SOURCE = 'shared/pageNames.ts';
const SKIP_DIRS = new Set(['__tests__', 'node_modules', 'data']);

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return SKIP_DIRS.has(name) ? [] : files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

function texts(path: string): string[] {
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, false, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) out.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

describe('product names come from one source (CIV-5147)', () => {
  it('the names, and the pages and MCP server that use them', () => {
    expect(PRODUCT_NAMES).toEqual({ live: 'Atlas Live', studio: 'Atlas Studio', mcp: MCP_PRODUCT_NAME });
    expect([PAGE_NAMES.liveProduct, PAGE_NAMES.studioProduct, PAGE_NAMES.aiAssistant]).toEqual([PRODUCT_NAMES.live, PRODUCT_NAMES.studio, PRODUCT_NAMES.mcp]);
    // The MCP server still calls itself Atlas Studio until the rename (CIV-5125).
    expect(SERVER_TITLE).toBe(MCP_SERVER_TITLE);
  });

  it('no hand-typed product name in any shown text outside shared/pageNames.ts', () => {
    const offenders = DIRS.flatMap(d => files(join(ROOT, d)))
      .filter(f => relative(ROOT, f) !== SOURCE)
      .flatMap(f => texts(f).filter(t => HAND_TYPED.test(t) && !t.includes('Credentials/')).map(t => `${relative(ROOT, f)}: ${t.slice(0, 80)}`));
    expect(offenders).toEqual([]);
  });
});
