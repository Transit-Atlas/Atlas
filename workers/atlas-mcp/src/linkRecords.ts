import { mcpDataKindsOf, type McpLinkRow } from '../../../shared/mcpLinks';
import { mcpTesterPathPattern, MCP_TESTER_PATH_PREFIX } from '../../../shared/rules/paths';
import { TOKEN_SOURCE } from './linkToken';

/** CIV-4237: one link's rows from the link_rows table (kinds stored as a JSON list), in the order they were added. */
export function rowsOf(all: ReadonlyArray<{ id: number; tester: string; city: string; kinds: string }>, tester: string): McpLinkRow[] {
  return all.filter(r => r.tester === tester).map(r => {
    let kinds: unknown = [];
    try { kinds = JSON.parse(r.kinds); } catch { kinds = []; }
    return { id: r.id, city: r.city, kinds: mcpDataKindsOf(kinds) };
  });
}

/**
 * CIV-4237: the token in a full link to this server (`<origin>/t/<token>/mcp`), or null for anything else, so an Internal
 * link's stored link can be checked against the stored hash before it is kept.
 */
export function linkTokenOf(link: string, origin: string): string | null {
  if (!link.startsWith(`${origin}${MCP_TESTER_PATH_PREFIX}`)) return null;
  return mcpTesterPathPattern(TOKEN_SOURCE).exec(link.slice(origin.length))?.[1] ?? null;
}
