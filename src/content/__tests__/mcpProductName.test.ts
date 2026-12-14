import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { MCP_SETUP } from '../../../shared/mcpDocsCopy';
import { AI_ASSISTANT_COPY } from '../../../shared/noticeCopy';
import { MCP_PRODUCT_NAME, PAGE_NAMES } from '../../../shared/pageNames';

/*
 * CIV-5127: the hosted MCP has one product name, MCP_PRODUCT_NAME (CIV-4977, Ryan picked "Atlas MCP"), and every place
 * that names the product reads it. This fails on the old names: "Atlas Studio MCP" in any text the site, the MCP, its
 * scripts or the legal pages show, and a bare "MCP" in the public product wording (the product page, the testers'
 * setup page, Terms and Privacy). The internal /internal/mcp page keeps its short title, "MCP" (PAGE_NAMES.mcpDocs).
 * Code comments and file names on disk (the credentials files) are not shown, so they don't count.
 */
const OLD_NAME = /Atlas Studio MCP/;
/** "MCP" with no "Atlas " before it: the bare word, where the product is meant. */
// CIV-5519 / CIV-5524: the AI apps' own button names ("Add custom MCP server", "MCP Server URL", "Connect this MCP server")
// are quoted as their screens show them; that is the app's word for any server, not a name for Atlas's.
const BARE = /(?<!Atlas )\bMCP\b(?! [Ss]erver)/;
const ROOT = resolve(__dirname, '../../..');
const DIRS = ['src', 'shared', 'mcp', 'workers', 'api'];
const LEGAL = ['docs/legal/TERMS.md', 'docs/legal/PRIVACY.md'];
const SKIP_DIRS = new Set(['__tests__', 'node_modules', 'data']);

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return SKIP_DIRS.has(name) ? [] : files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

/** Every string, template piece and JSX text in a file: what can reach a screen or a log, never its comments. */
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

describe('the MCP product name (CIV-5127)', () => {
  it('is Atlas MCP on its product page; the footer link and the internal page say MCP', () => {
    expect(MCP_PRODUCT_NAME).toBe('Atlas MCP');
    expect(PAGE_NAMES.aiAssistant).toBe(MCP_PRODUCT_NAME);
    expect(PAGE_NAMES.mcpDocs).toBe('MCP');
    expect(PAGE_NAMES.mcp).toBe('MCP');
  });

  it('no "Atlas Studio MCP" in any shown text', () => {
    const offenders = DIRS.flatMap(d => files(join(ROOT, d))).flatMap(f =>
      texts(f).filter(t => OLD_NAME.test(t) && !t.includes('Credentials/')).map(t => `${relative(ROOT, f)}: ${t.slice(0, 80)}`));
    expect(offenders).toEqual([]);
  });

  for (const file of LEGAL) {
    it(`${file} names it only as the shared name`, () => {
      const text = readFileSync(join(ROOT, file), 'utf8').replace(/Atlas%20MCP/g, MCP_PRODUCT_NAME);
      expect(text).not.toMatch(OLD_NAME);
      expect(text.split('\n').filter(line => BARE.test(line))).toEqual([]);
      expect(text).toContain(MCP_PRODUCT_NAME);
    });
  }

  it('the product page and the testers’ setup page never call it a bare MCP', () => {
    const shown = JSON.stringify([AI_ASSISTANT_COPY, MCP_SETUP]);
    expect(shown).not.toMatch(OLD_NAME);
    expect(shown.match(new RegExp(BARE.source, 'g')) ?? []).toEqual([]);
  });
});
