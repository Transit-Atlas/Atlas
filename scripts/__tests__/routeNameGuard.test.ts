import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-3509: every MCP answer names a route as the map does, through mcp/routeName.ts (routeLabels). This fails on
// a tool output built from the feed's raw names: `name: x.longName`, `${x.name} ${x.longName}` or `${l[0]} ${l[1]}`.
const DIR = join(__dirname, '../../mcp');
const RAW = [
  /\bname:\s*[\w.]+\.longName\b/,
  /\$\{\s*[\w.]+\.name\s*\}\s*\$\{\s*[\w.]+\.longName\s*\}/,
  /`\$\{[\w.]+\.name\} \$\{[\w.]+\.longName\}`/,
  /\$\{l\[0\]\}\$\{l\[1\]/,
];
// Files that read or write data, not answers (the local index build keeps the feed's names for the files it writes).
const DATA_FILES = new Set(['localData.ts', 'splitBuild.ts']);

describe('MCP route names come from routeLabels (CIV-3509)', () => {
  it('no tool output uses a raw route long name', () => {
    const hits: string[] = [];
    for (const f of readdirSync(DIR).filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts') && !DATA_FILES.has(f))) {
      readFileSync(join(DIR, f), 'utf8').split('\n').forEach((line, i) => { if (RAW.some(re => re.test(line))) hits.push(`${f}:${i + 1}`); });
    }
    expect(hits).toEqual([]);
  });
});
