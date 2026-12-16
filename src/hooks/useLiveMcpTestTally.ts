import { useEffect, useState } from 'react';
import { MCP_TEST_TALLY, MCP_TEST_TALLY_DEV_URL, type McpTestTally } from '../../shared/mcpTestTally';

/**
 * CIV-5229: the MCP Analytics test table's tally. It starts as the committed one and swaps to the one the dev server builds
 * from the saved rounds, so a graded round shows on refresh with no commit. Where the dev server can't build it (no saved
 * rounds on this Mac, a built site) the committed tally stays.
 */
export function useLiveMcpTestTally(onReadAt?: (iso: string) => void): McpTestTally {
  const [tally, setTally] = useState<McpTestTally>(MCP_TEST_TALLY);
  useEffect(() => {
    let live = true;
    fetch(MCP_TEST_TALLY_DEV_URL)
      .then(r => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? r.json() as Promise<McpTestTally> : null))
      .then(t => {
        if (live && t && Array.isArray(t.apps)) {
          setTally(t);
          // CIV-6102: the dev server's tally is the read figures; the committed fallback reports nothing.
          onReadAt?.(new Date().toISOString());
        }
      })
      .catch(() => { /* keep the committed tally */ });
    return () => { live = false; };
  }, [onReadAt]);
  return tally;
}
