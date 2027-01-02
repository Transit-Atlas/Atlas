/**
 * GitHub issue reads and writes for Atlas background agents. Atlas's issues live in the private
 * ISSUES_REPO (CIV-4572); the code and its Actions stay on the public repo. Workflows pass
 * ISSUES_TOKEN (secret ATLAS_INTERNAL_ISSUES_TOKEN: issues read/write on ISSUES_REPO only),
 * since a run's own GITHUB_TOKEN reaches only the repo it runs in. Logs nothing.
 */

/** The private repo that holds Atlas's GitHub issues (CIV-4572). */
export const ISSUES_REPO = 'Transit-Atlas/Atlas-Internal';
// CODE_REPO (the public code repo) lives in shared/codeRepo.ts so the Workers can import it without this Node-only file.
export { CODE_REPO } from '../../../shared/codeRepo.ts';

/** The token for ISSUES_REPO: ISSUES_TOKEN in Actions, else GITHUB_TOKEN (a local gh login that can see it). */
export function issuesToken(): string | undefined {
  return process.env.ISSUES_TOKEN || process.env.GITHUB_TOKEN;
}

export interface GithubIssue {
  number: number;
  title: string;
  body: string;
  url: string;
  comments: { author: string; body: string; createdAt: string }[];
}

/** Every Atlas GitHub issue number mentioned in the text (#123, issues/123 links). */
export function githubIssueRefs(text: string, repo = ISSUES_REPO): number[] {
  const found = new Set<number>();
  const link = new RegExp(`github\\.com/${repo.replace('/', '\\/')}/issues/(\\d+)`, 'gi');
  for (const m of text.matchAll(link)) found.add(Number(m[1]));
  for (const m of text.matchAll(/(?:^|[\s(])(?:GH-?|#)(\d{3,5})\b/g)) found.add(Number(m[1]));
  return [...found].sort((a, b) => a - b);
}

export async function getGithubIssue(
  number: number,
  opts: { repo?: string; token?: string; fetchImpl?: typeof fetch } = {},
): Promise<GithubIssue> {
  const repo = opts.repo ?? ISSUES_REPO;
  const f = opts.fetchImpl ?? fetch;
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
  const token = opts.token ?? issuesToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const issueRes = await f(`https://api.github.com/repos/${repo}/issues/${number}`, { headers });
  if (!issueRes.ok) throw new Error(`GitHub issue ${number}: ${issueRes.status}`);
  const issue = (await issueRes.json()) as { number: number; title: string; body: string | null; html_url: string };

  const comments: GithubIssue['comments'] = [];
  for (let page = 1; page <= 10; page++) {
    const res = await f(`https://api.github.com/repos/${repo}/issues/${number}/comments?per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`GitHub comments ${number}: ${res.status}`);
    const batch = (await res.json()) as { user: { login: string } | null; body: string | null; created_at: string }[];
    comments.push(...batch.map((c) => ({ author: c.user?.login ?? '', body: c.body ?? '', createdAt: c.created_at })));
    if (batch.length < 100) break;
  }
  return { number: issue.number, title: issue.title, body: issue.body ?? '', url: issue.html_url, comments };
}

/**
 * A request to the issues repo's GitHub REST API (ISSUES_REPO with issuesToken()), shared by the
 * ops and feed scripts that file or close issues (CIV-4057, CIV-4572). Throws on a non-2xx answer:
 * "GitHub <METHOD> <path>: HTTP <status> <body>", or "GitHub <path>: HTTP <status>" with
 * `shortError` (feed-problem-watch's wording, which never prints the response body).
 */
export async function githubRepoFetch(path: string, init?: RequestInit, opts: { shortError?: boolean } = {}): Promise<Response> {
  const res = await fetch(`https://api.github.com/repos/${ISSUES_REPO}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${issuesToken()}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    throw new Error(opts.shortError ? `GitHub ${path}: HTTP ${res.status}` : `GitHub ${init?.method ?? 'GET'} ${path}: HTTP ${res.status} ${await res.text()}`);
  }
  return res;
}
