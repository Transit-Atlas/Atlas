import { mcpTesterPathPattern, MCP_ENDPOINT_PATH } from '../../../shared/rules/paths';
/** A tester token's shape, as regex source: the path pattern (linkRecords.ts) and the headers' check read the same one. */
export const TOKEN_SOURCE = '[A-Za-z0-9_-]{20,128}';
const TOKEN = new RegExp(`^${TOKEN_SOURCE}$`);
/**
 * A tester's token from their link, for /t/<token>/mcp (the private link) or /mcp with the token in a header
 * (Authorization: Bearer, X-Api-Key), as Copilot Studio documents (CIV-1854). CIV-5856: a ?key= query is no longer read,
 * so a token never sits in an address's query (no call used it from Dec 16 to Dec 20, 2026). Undefined when the request
 * is for neither endpoint; '' when /mcp has no well-formed token. Tokens are never logged.
 */
export function linkToken(request: Request, url: URL): string | undefined {
  const inPath = mcpTesterPathPattern().exec(url.pathname);
  if (inPath) return TOKEN.test(inPath[1]) ? inPath[1] : '';
  if (url.pathname !== MCP_ENDPOINT_PATH && url.pathname !== `${MCP_ENDPOINT_PATH}/`) return undefined;
  const given = headerToken(request) ?? '';
  return TOKEN.test(given) ? given : '';
}

const headerToken = (request: Request): string | null =>
  /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1] ?? request.headers.get('X-Api-Key');

/** CIV-5856: which way linkToken read the token from, for the call log (calls.token_via). Never the token itself. */
export type TokenVia = 'path' | 'header';
export function tokenVia(_request: Request, url: URL): TokenVia {
  return mcpTesterPathPattern().test(url.pathname) ? 'path' : 'header';
}
