import { mcpTesterPathPattern, MCP_ENDPOINT_PATH } from '../../../shared/rules/paths';
/** A tester token's shape, as regex source: the path pattern (linkRecords.ts) and the headers' check read the same one. */
export const TOKEN_SOURCE = '[A-Za-z0-9_-]{20,128}';
const TOKEN = new RegExp(`^${TOKEN_SOURCE}$`);
/**
 * A tester's token from their link, for /t/<token>/mcp (the private link) or /mcp with the token in a header
 * (Authorization: Bearer, X-Api-Key) or a ?key= query: the ways Copilot Studio documents (CIV-1854). Undefined when the
 * request is for neither endpoint; '' when /mcp has no well-formed token. Tokens are never logged.
 */
export function linkToken(request: Request, url: URL): string | undefined {
  const inPath = mcpTesterPathPattern().exec(url.pathname);
  if (inPath) return TOKEN.test(inPath[1]) ? inPath[1] : '';
  if (url.pathname !== MCP_ENDPOINT_PATH && url.pathname !== `${MCP_ENDPOINT_PATH}/`) return undefined;
  const given = headerToken(request) ?? url.searchParams.get('key') ?? '';
  return TOKEN.test(given) ? given : '';
}

const headerToken = (request: Request): string | null =>
  /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1] ?? request.headers.get('X-Api-Key');

/** CIV-5856: which of the three ways linkToken read the token from, for the call log (calls.token_via). Never the token itself. */
export type TokenVia = 'path' | 'header' | 'query';
export function tokenVia(request: Request, url: URL): TokenVia {
  if (mcpTesterPathPattern().test(url.pathname)) return 'path';
  return headerToken(request) != null ? 'header' : 'query';
}
