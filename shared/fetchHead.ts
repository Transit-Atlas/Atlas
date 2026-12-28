/**
 * The first `bytes` bytes of a published route file, a JSON object. CIV-7760: of a file stored compressed, a range may be cut from the compressed bytes, so
 * an answer that names a Content-Encoding or doesn't start with { (some Brotli files start with [) is dropped and the whole file asked for, which fetch unpacks.
 */
export async function fetchHead(url: string, bytes: number, init: RequestInit = {}, get: typeof fetch = fetch): Promise<Response> {
  const part = await get(url, { ...init, headers: { Range: `bytes=0-${bytes - 1}` } });
  if (!part.ok) return part;
  const head = await part.text().catch(() => '');
  return !part.headers.get('content-encoding') && /^\s*\{/.test(head) ? new Response(head, { status: part.status }) : get(url, init);
}
