/**
 * CIV-6008: vercel.json's redirects, rewrites and headers, applied by the Cloudflare site Worker as Vercel applies them, so
 * the rules stay in one file while both hosts serve the site (and after, until they are moved). Vercel's order: headers
 * collect from every matching rule; the first matching redirect answers; then a real file; then the first matching
 * rewrite. Sources use Vercel's path patterns: `:name`, `:name*` (any number of segments), `:name(regex)` and `(regex)`.
 * https://vercel.com/docs/project-configuration#rewrites
 */
export interface Has { type: 'header' | 'query' | 'host' | 'cookie'; key?: string; value?: string }
export interface Rule { source: string; has?: Has[]; missing?: Has[] }
export interface Redirect extends Rule { destination: string; permanent?: boolean; statusCode?: number }
export interface Rewrite extends Rule { destination: string }
export interface HeaderRule extends Rule { headers: { key: string; value: string }[] }
export interface VercelConfig { redirects?: Redirect[]; rewrites?: Rewrite[]; headers?: HeaderRule[] }

type Params = Record<string, string>;

/** A Vercel `(?i)` inline flag becomes the JS `i` flag. */
function regex(value: string, whole = true): RegExp {
  const insensitive = value.startsWith('(?i)');
  const body = insensitive ? value.slice(4) : value;
  return new RegExp(whole ? `^(?:${body})$` : body, insensitive ? 'i' : '');
}

const compiled = new Map<string, { re: RegExp; names: string[] }>();

/** A source pattern as a RegExp, with its parameter names in group order (unnamed groups are "1", "2", ...). */
export function sourcePattern(source: string): { re: RegExp; names: string[] } {
  const hit = compiled.get(source);
  if (hit) return hit;
  const names: string[] = [];
  let unnamed = 0;
  let out = '';
  for (let i = 0; i < source.length;) {
    const rest = source.slice(i);
    const param = /^\/:([A-Za-z_]\w*)\*/.exec(rest) ?? null;
    if (param) { names.push(param[1]); out += '(?:/(.*))?'; i += param[0].length; continue; }
    const named = /^:([A-Za-z_]\w*)(\((?:[^()\\]|\\.|\([^()]*\))*\))?/.exec(rest);
    if (named) { names.push(named[1]); out += named[2] ? `(${named[2].slice(1, -1)})` : '([^/]+)'; i += named[0].length; continue; }
    const group = /^\((?:[^()\\]|\\.|\([^()]*\))*\)/.exec(rest);
    if (group) { names.push(String(++unnamed)); out += `(${group[0].slice(1, -1)})`; i += group[0].length; continue; }
    out += /[.+?^${}[\]|\\]/.test(source[i]) ? `\\${source[i]}` : source[i];
    i++;
  }
  const result = { re: new RegExp(`^${out}$`), names };
  compiled.set(source, result);
  return result;
}

function hasMatches(cond: Has, request: Request, url: URL): boolean {
  const test = (v: string | null) => v !== null && (cond.value === undefined || regex(cond.value).test(v));
  switch (cond.type) {
    case 'header': return test(request.headers.get(cond.key ?? ''));
    case 'query': return test(url.searchParams.get(cond.key ?? ''));
    case 'host': return test(url.hostname);
    case 'cookie': {
      const pair = (request.headers.get('cookie') ?? '').split(/;\s*/).find(c => c.startsWith(`${cond.key}=`));
      return test(pair ? decodeURIComponent(pair.slice((cond.key ?? '').length + 1)) : null);
    }
  }
}

/** The rule's parameters when it applies to this request, else null. */
export function matchRule(rule: Rule, request: Request, url: URL): Params | null {
  const { re, names } = sourcePattern(rule.source);
  const m = re.exec(url.pathname);
  if (!m) return null;
  if (rule.has && !rule.has.every(h => hasMatches(h, request, url))) return null;
  if (rule.missing && rule.missing.some(h => hasMatches(h, request, url))) return null;
  const params: Params = {};
  names.forEach((name, i) => { params[name] = m[i + 1] ?? ''; });
  return params;
}

/** A destination with `:name` and `$n` filled in; the request's query is kept, the destination's own keys winning. */
export function fillDestination(destination: string, params: Params, url: URL): string {
  const filled = destination
    .replace(/:([A-Za-z_]\w*)\*?/g, (whole, name: string) => (name in params ? params[name] : whole))
    .replace(/\$(\d+)/g, (whole, n: string) => params[n] ?? whole);
  const external = /^https?:\/\//.test(filled);
  const target = new URL(filled, external ? undefined : url.origin);
  for (const [k, v] of url.searchParams) if (!target.searchParams.has(k)) target.searchParams.append(k, v);
  return external ? target.toString() : `${target.pathname}${target.search}`;
}

/** The headers every matching rule adds, in order. */
export function headersFor(config: VercelConfig, request: Request, url: URL): [string, string][] {
  return (config.headers ?? []).flatMap(rule => (matchRule(rule, request, url) ? rule.headers.map(h => [h.key, h.value] as [string, string]) : []));
}

/** The first matching redirect: where to and with which status (Vercel: 308 unless `permanent: false`, which is 307). */
export function redirectFor(config: VercelConfig, request: Request, url: URL): { location: string; status: number } | null {
  for (const rule of config.redirects ?? []) {
    const params = matchRule(rule, request, url);
    if (params) return { location: fillDestination(rule.destination, params, url), status: rule.statusCode ?? (rule.permanent === false ? 307 : 308) };
  }
  return null;
}

/** The first matching rewrite's destination (a path with its query, or a full URL to fetch). */
export function rewriteFor(config: VercelConfig, request: Request, url: URL): string | null {
  for (const rule of config.rewrites ?? []) {
    const params = matchRule(rule, request, url);
    if (params) return fillDestination(rule.destination, params, url);
  }
  return null;
}
