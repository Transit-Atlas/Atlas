import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOOLS, handlers as scheduleHandlers } from './tools';
import { liveNowHandlers } from './liveNowTools';
import { onDemandHandlers } from './onDemandTools';
import { nightHandlers } from './nightTools';
import { coverageHandlers } from './coverageTools';
import { SERVER_TOOLS, serverHandlers } from './serverTools';

const src = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const SERVERS = { local: src('./atlas-mcp.ts'), hosted: src('../workers/atlas-mcp/src/index.ts') };

describe('one tool list for both MCP servers (CIV-4239)', () => {
  it('lists the same tools, names and descriptions, as each server built for itself before', () => {
    // The list both servers built on their own before CIV-4239: tools.ts's tools that the five handler sets answer.
    const before = { ...scheduleHandlers, ...liveNowHandlers, ...onDemandHandlers, ...nightHandlers, ...coverageHandlers };
    const shape = (tools: ReadonlyArray<{ name: string; description?: string }>) => tools.map(t => [t.name, t.description]);
    expect(shape(SERVER_TOOLS)).toEqual(shape(TOOLS.filter(t => t.name in before)));
    expect(Object.keys(serverHandlers).sort()).toEqual(Object.keys(before).sort());
    expect(SERVER_TOOLS.length).toBeGreaterThan(20);
  });

  it.each(Object.entries(SERVERS))('the %s server takes its tools from serverTools, not its own handler list', (_, text) => {
    expect(text).toMatch(/from '[./]*(mcp\/)?serverTools'|import\('\.\/serverTools'\)/);
    for (const own of ['liveNowHandlers', 'onDemandHandlers', 'nightHandlers', 'coverageHandlers', 'withScheduleWarning']) expect(text).not.toContain(own);
  });
});
