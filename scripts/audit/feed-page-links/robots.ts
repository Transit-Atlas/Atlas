/** CIV-8131: may our check read this address? Read before anything else on a site, and a refusal is final: nothing is retried under another name. */

/** The name this check gives itself, in robots.txt and in the requests it sends. */
export const CHECK_NAME = 'atlas-feed-page-check';

interface Group { agents: string[]; rules: Array<{ allow: boolean; path: string }> }

function groups(text: string): Group[] {
  const out: Group[] = [];
  let open = false;
  for (const raw of text.split(/\r\n?|\n/)) {
    const m = /^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i.exec(raw.replace(/#.*$/, ''));
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'user-agent') {
      if (!open) out.push({ agents: [], rules: [] });
      out[out.length - 1].agents.push(m[2].toLowerCase());
      open = true;
    } else if (key === 'allow' || key === 'disallow') {
      open = false;
      if (out.length && m[2]) out[out.length - 1].rules.push({ allow: key === 'allow', path: m[2] });
    }
  }
  return out;
}

/** A robots.txt path against an address's path: `*` is anything, a closing `$` is the end. */
function covers(rule: string, path: string): boolean {
  const end = rule.endsWith('$');
  const body = (end ? rule.slice(0, -1) : rule).split('*').map(p => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${body}${end ? '$' : ''}`).test(path);
}

/**
 * Why a robots.txt refuses us, or null when it lets us read `url`. A file that blocks Claude or Anthropic by name, from any
 * page, is a refusal whatever the block is for (data-and-deploys.md). Otherwise the longest rule that fits decides, allow on a tie.
 */
export function robotsRefusal(text: string, url: string): string | null {
  const all = groups(text);
  if (all.some(g => g.agents.some(a => /claude|anthropic/.test(a)) && g.rules.some(r => !r.allow))) return 'its robots.txt blocks Claude';
  const named = all.filter(g => g.agents.some(a => a !== '*' && CHECK_NAME.startsWith(a)));
  const rules = (named.length ? named : all.filter(g => g.agents.includes('*'))).flatMap(g => g.rules);
  const { pathname, search } = new URL(url);
  const fits = rules.filter(r => covers(r.path, pathname + search)).sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow));
  return fits.length && !fits[0].allow ? 'its robots.txt does not allow this page' : null;
}
