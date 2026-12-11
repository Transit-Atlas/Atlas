import { MCP_TESTERS_API_URL, MCP_TESTERS_CHANGE_HEADER } from '../../shared/mcpTesters';
import type { McpLinkChange } from '../../shared/mcpLinks';

/**
 * CIV-2202, CIV-4222, CIV-4237: changes a link through the local API (make, stop, settings, rename, rows); the admin token
 * stays on the Mac. The change goes as a JSON body, so a full link never sits in a URL.
 */
export async function changeLink(c: McpLinkChange): Promise<{ ok: boolean; link?: string; error?: string | null }> {
  try {
    const res = await fetch(MCP_TESTERS_API_URL, { method: 'POST', headers: { [MCP_TESTERS_CHANGE_HEADER]: '1', 'Content-Type': 'application/json' }, body: JSON.stringify(c) });
    const body = await res.json() as { link?: string; revoked?: boolean; updated?: boolean; error?: string | null };
    return { ok: res.ok && (c.action === 'make' ? !!body.link : c.action === 'stop' ? body.revoked === true : body.updated === true), link: body.link, error: body.error };
  } catch { return { ok: false }; }
}
