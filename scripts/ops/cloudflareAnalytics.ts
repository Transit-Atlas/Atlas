/** Cloudflare's own figures (its GraphQL analytics), read with the key that can read the account's analytics. Shared by the daily storage check and the site's traffic check. */
export async function graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error('CLOUDFLARE_API_TOKEN is not set');
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Cloudflare analytics answered HTTP ${res.status}`);
  const body = (await res.json()) as { data?: T; errors?: Array<{ message: string }> | null };
  if (body.errors?.length) throw new Error(`Cloudflare analytics: ${body.errors.map(e => e.message).join('; ').slice(0, 300)}`);
  return body.data!;
}
