import type { IncomingMessage } from 'http';

/**
 * CIV-4923: the local API dev server's Node request as a fetch Request, headers and body both. The body used to be left
 * out, so every POST that sends JSON (the MCP page's "Make link" and its other link changes, CIV-4237) reached its
 * handler empty and answered "Not found".
 */
export async function devFetchRequest(req: IncomingMessage, port: number): Promise<Request> {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
  const method = req.method ?? 'GET';
  let body: Buffer | undefined;
  if (method !== 'GET' && method !== 'HEAD') {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    if (chunks.length) body = Buffer.concat(chunks);
  }
  return new Request(`http://localhost:${port}${req.url}`, { method, headers, ...(body ? { body: new Uint8Array(body) } : {}) });
}
