/**
 * The first `bytes` bytes of a published file. CIV-7760: of a file stored compressed, a range is cut from the compressed bytes (or the range
 * is ignored), so its answer names a Content-Encoding and the whole file is asked for instead, which fetch unpacks.
 */
export async function fetchHead(url: string, bytes: number, init: RequestInit = {}, get: typeof fetch = fetch): Promise<Response> {
  const part = await get(url, { ...init, headers: { Range: `bytes=0-${bytes - 1}` } });
  if (!part.ok || !part.headers.get('content-encoding')) return part;
  await part.body?.cancel().catch(() => {});
  return get(url, init);
}
