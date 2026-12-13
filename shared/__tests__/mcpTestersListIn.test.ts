import { describe, expect, it } from 'vitest';
import { listIn } from '../mcpTesters';

// CIV-4237 follow-up: a hosted MCP on older code than the page (no migration 0004) answers "available" without the list
// the MCP page reads; the page must show "unavailable" or "none" instead of going blank.
describe('listIn', () => {
  it('gives the list when the answer has it', () => {
    expect(listIn({ available: true, calls: [{ id: 1 }] }, 'calls')).toEqual([{ id: 1 }]);
  });
  it('gives null when an available answer has no list (older hosted MCP)', () => {
    expect(listIn({ available: true }, 'calls')).toBeNull();
    expect(listIn({ available: true, testers: 'x' }, 'testers')).toBeNull();
  });
  it('gives null when the answer is unavailable or not an object', () => {
    expect(listIn({ available: false, calls: [] }, 'calls')).toBeNull();
    expect(listIn(null, 'calls')).toBeNull();
    expect(listIn('error', 'calls')).toBeNull();
  });
});
