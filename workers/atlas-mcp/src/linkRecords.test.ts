import { describe, expect, it } from 'vitest';
import { linkTokenOf, rowsOf } from './linkRecords';
import { MCP_DATA_KINDS, MCP_LINK_KINDS, MCP_LINK_KIND_KEPT, MCP_LINK_KIND_AGENCY, MCP_LINK_KIND_DEFAULT, isMcpLinkKind, mcpDataKindsOf } from '../../../shared/mcpLinks';

const ORIGIN = 'https://mcp.example';
const FAKE = 'x'.repeat(32);

// CIV-4237 (CIV-4228's plan, approved by Ryan): three kinds, Internal kept forever and the only one with a stored link.
describe('link kinds', () => {
  it('are Internal, Agency and Tester; new links are Testers', () => {
    expect(MCP_LINK_KINDS).toEqual(['internal', 'tester', 'agency']);
    expect(MCP_LINK_KIND_KEPT).toBe('internal');
    expect(MCP_LINK_KIND_AGENCY).toBe('agency');
    expect(MCP_LINK_KIND_DEFAULT).toBe('tester');
    expect(isMcpLinkKind('agency')).toBe(true);
    expect(isMcpLinkKind('Internal')).toBe(false);
  });
});

describe('a link\'s rows', () => {
  it('keeps the known data kinds in order, dropping unknown ones and repeats', () => {
    expect(MCP_DATA_KINDS).toEqual(['schedules', 'history', 'live-now', 'live-past']);
    expect(mcpDataKindsOf(['live-past', 'live-now', 'nope', 'live-now'])).toEqual(['live-now', 'live-past']);
    expect(mcpDataKindsOf('live-now')).toEqual([]);
  });
  it('reads only the asked link\'s rows, a broken kinds list as none', () => {
    const all = [
      { id: 1, tester: 'a', city: 'Toronto (TTC)', kinds: '["live-now","live-past"]' },
      { id: 2, tester: 'b', city: 'Spokane', kinds: '["schedules"]' },
      { id: 3, tester: 'a', city: 'Ottawa', kinds: 'not json' },
    ];
    expect(rowsOf(all, 'a')).toEqual([{ id: 1, city: 'Toronto (TTC)', kinds: ['live-now', 'live-past'] }, { id: 3, city: 'Ottawa', kinds: [] }]);
  });
});

describe('an Internal link\'s full link', () => {
  it('gives the token only for a link to this server', () => {
    expect(linkTokenOf(`${ORIGIN}/t/${FAKE}/mcp`, ORIGIN)).toBe(FAKE);
    expect(linkTokenOf(`https://other.example/t/${FAKE}/mcp`, ORIGIN)).toBeNull();
    expect(linkTokenOf(`${ORIGIN}/t/short/mcp`, ORIGIN)).toBeNull();
    expect(linkTokenOf(`${ORIGIN}/t/${FAKE}/mcp/extra`, ORIGIN)).toBeNull();
  });
});
