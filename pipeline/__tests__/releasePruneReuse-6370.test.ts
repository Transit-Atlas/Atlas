import { describe, expect, it } from 'vitest';
import { keysStillServed } from '../releasePrune';

describe('release prune and reused MCP groups (CIV-6370)', () => {
  it('pruning keeps the files of a pruned release that a kept release still serves', () => {
    const keys = ['atlas/releases/release-h/mcp/agencies/ttc/stops.json', 'atlas/releases/release-h/mcp/agencies/yrt/stops.json', 'atlas/releases/release-h/mcp/manifest.json', 'atlas/releases/release-h/agencies/ttc.json', 'atlas/releases/release-g/mcp/history/ttc/0.json'];
    expect([...keysStillServed(keys, [{ 'agencies/ttc': 'release-h', 'history/ttc': 'release-h' }, undefined])]).toEqual(['atlas/releases/release-h/mcp/agencies/ttc/stops.json']);
  });
});
