import { describe, expect, it } from 'vitest';
import { MCP_LINK_NAME } from './mcpLinks';

// CIV-5021: test links take Ryan's names with the item in brackets (CIV-4927's pattern).
describe('MCP link names', () => {
  it('takes brackets, as in "API test (CIV-4963)"', () => {
    for (const n of ['API test (CIV-4963)', 'Limit test (CIV-4995)', 'mcp-chat_2.v1']) expect(MCP_LINK_NAME.test(n)).toBe(true);
  });
  it('still refuses other characters and names over 60', () => {
    for (const n of ['', 'a/b', 'a"b', "a'b", '<b>', 'x'.repeat(61)]) expect(MCP_LINK_NAME.test(n)).toBe(false);
  });
});
