import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Ryan, 2026-12-11: Atlas is for planners, never framed around riders ("this is not a tool for riders"). The MCP's texts
// and the Docs page say what the schedule or the recordings show ("the time since the last vehicle", "departures from
// those stops"), not what a rider gets. Comments are not read. A use with no planner wording goes in KEPT with why.
const KEPT: ReadonlyArray<{ file: string; text: string; why: string }> = [];

const RIDER = /\briders?('s)?\b|\brider-facing\b/gi;
const withoutComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const files = [
  ...readdirSync('mcp').filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts')).map(f => join('mcp', f)),
  'mcp/README.md',
  'src/pages/AboutDocsPage.tsx',
  'shared/liveGlossary.ts',
  'shared/noticeCopy/live.ts',
  'mcp/docsMethods.generated.ts',
];

describe('no rider framing in the MCP and Docs text (Ryan, 2026-12-11)', () => {
  it('names no rider outside the kept uses', () => {
    const found: string[] = [];
    for (const file of files) {
      const text = file.endsWith('.md') ? readFileSync(file, 'utf8') : withoutComments(readFileSync(file, 'utf8'));
      for (const line of text.split('\n')) {
        if (!RIDER.test(line)) continue;
        RIDER.lastIndex = 0;
        if (KEPT.some(k => k.file === file && line.includes(k.text))) continue;
        found.push(`${file}: ${line.trim().slice(0, 140)}`);
      }
      RIDER.lastIndex = 0;
    }
    expect(found).toEqual([]);
  });
});
