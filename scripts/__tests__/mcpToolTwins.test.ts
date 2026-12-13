import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { expectOnlyShrinks, stripComments } from '../../shared/__tests__/onlyShrinks';

// CIV-3616 (refactor Phase 0, CIV-3534 §3, Phase 1A): each MCP tool has one handler, and each MCP data function one
// definition. CIV-3633 retired the schedule-zip twins (localTools.ts, and localData.ts's tripTimes, departuresAtStop and
// agencyLabel); Ryan picked the app's counting (tripData.ts / tripTools.ts) as the only copy. The counts are a baseline
// that can only shrink: a tool gaining a second handler, or a new same-named function in a second MCP file, fails.
const MCP_FILES = execSync('git ls-files mcp workers/atlas-mcp/src', { encoding: 'utf8' })
  .split('\n').filter(f => /\.(ts|mts)$/.test(f) && !/\.test\.|\.d\.ts$|\.generated\./.test(f));
const TOOL_NAMES = [...readFileSync('mcp/toolDefs.ts', 'utf8').matchAll(/\{ name: '([a-z_]+)'/g)].map(m => m[1]);
const texts = MCP_FILES.map(f => [f, stripComments(readFileSync(f, 'utf8'))] as const);

describe('one handler per MCP tool (CIV-3616)', () => {
  it('reads the tool list and the MCP files', () => {
    expect(TOOL_NAMES.length).toBeGreaterThan(20);
    expect(MCP_FILES).toContain('mcp/tools.ts');
  });

  it('handlers per tool only shrink', () => {
    const found: Record<string, number> = {};
    for (const tool of TOOL_NAMES) {
      const handler = new RegExp(`^\\s+${tool}: (async )?\\(`, 'gm');
      const n = texts.reduce((sum, [, text]) => sum + (text.match(handler)?.length ?? 0), 0);
      expect(n, `${tool} has no handler`).toBeGreaterThan(0);
      if (n > 1) found[tool] = n;
    }
    expectOnlyShrinks('mcpToolHandlers', found, { about: 'CIV-3616: MCP tools with more than one handler (count of handlers). Phase 1A (CIV-3617) diffs each twin on real feeds before one is removed; a tool gaining a second handler fails.' });
  });

  it('trip counting has one copy: no MCP file reads schedule zips or the pipeline\'s stop-to-stop runs (CIV-3633)', () => {
    expect(MCP_FILES).not.toContain('mcp/localTools.ts');
    const hits = texts.filter(([, text]) => /pipeline\/(stopToStop|parseGtfs)/.test(text)).map(([f]) => f);
    expect(hits).toEqual([]);
  });

  it('exported MCP functions defined in more than one file only shrink', () => {
    const where = new Map<string, string[]>();
    for (const [f, text] of texts) {
      for (const m of text.matchAll(/^export (?:async )?function\s+(\w+)|^export const (\w+)\s*=\s*(?:async\s*)?\(/gm)) {
        const name = m[1] ?? m[2];
        where.set(name, [...(where.get(name) ?? []), f]);
      }
    }
    const found = Object.fromEntries([...where].filter(([, fs]) => fs.length > 1).map(([name, fs]) => [name, fs.length]));
    expectOnlyShrinks('mcpFunctionTwins', found, { about: 'CIV-3616: exported functions defined under the same name in more than one MCP file (count of files). Merging the twins (CIV-3617 1A) lowers a count; a new twin fails.' });
  });

  it('route rows are grouped into branches in one place (CIV-3891)', () => {
    // Ryan picked 1 on CIV-3731: route_frequency's branch list and its hourly columns group a route's rows the same way, by
    // branchGroupKey (atlasData/branches.ts). A key built from a direction and an end stop anywhere else is a second grouping.
    const atlasData = texts.find(([f]) => f === 'mcp/atlasData/branches.ts')![1];
    const body = (name: string) => atlasData.slice(atlasData.indexOf(`function ${name}(`), atlasData.indexOf('\n}\n', atlasData.indexOf(`function ${name}(`)));
    expect(body('branchListKey')).toContain('branchGroupKey(');
    expect(body('hourlyFrequency')).toContain('branchGroupKey(');
    // The two keying functions themselves are the one place; a template key anywhere else counts.
    const outsideKeying = (f: string, text: string) => f !== 'mcp/atlasData/branches.ts' ? text
      : ['branchGroupKey', 'branchListKey'].reduce((t, name) => t.replace(body(name), ''), text);
    expect(body('branchesOf')).toContain('branchListKey(');
    const found: Record<string, number> = {};
    for (const [f, text] of texts) {
      const n = outsideKeying(f, text).match(/`\$\{[^`}]*direction[^`}]*\}\|(?:to:)?\$\{(?:end|to)\b/gi)?.length ?? 0;
      if (n > 0) found[f] = n;
    }
    expectOnlyShrinks('mcpBranchGrouping', found, { about: 'CIV-3891: MCP code that groups route rows by a direction and an end stop (template keys), per file. branchGroupKey and branchListKey (branches.ts) are the one grouping and are not counted; any other is a second grouping and fails. CIV-4670 took it to 0.' });
  });
});
