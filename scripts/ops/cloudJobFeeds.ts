/** CIV-6880: the feed= lines of a cloud job's tag message (scripts/ops/cloud-job-feeds.ts). */
export interface FeedRequest { slug: string; name: string | null }

export function feedRequests(message: string): FeedRequest[] {
  return message.split('\n').filter(l => l.startsWith('feed=')).map(line => {
    const m = /^feed=([a-z0-9-]+)(?:@([A-Za-z0-9_-]+))?$/.exec(line);
    if (!m) throw new Error(`Not a feed (<slug> or <slug>@<archived name>): ${line.slice(5)}`);
    return { slug: m[1], name: m[2] ?? null };
  });
}
