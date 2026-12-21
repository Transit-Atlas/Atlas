/**
 * CIV-5823: atlas-live's lifecycle rules, from the shared values in shared/rules/live.ts.
 *
 *   npx tsx scripts/ops/live-lifecycle.ts            check (read-only): exit 1 when the bucket's rules disagree with them
 *   npx tsx scripts/ops/live-lifecycle.ts --apply    set the rules (a production bucket write: only with Ryan's go-ahead)
 *
 * What is true: only the raw recorder prefixes (liveRawPrefixes) may ever be deleted, after exactly LIVE_RAW_KEPT_DAYS, and
 * only while LIVE_RAW_DELETE_RULE_ON; no rule may be able to delete LIVE_TRIP_RECORD_PREFIX (the lasting trip record), so a
 * whole-bucket rule, or a prefix that covers `trips/`, always fails the check.
 *
 * Env: CLOUDFLARE_API_TOKEN (R2 read for the check; R2 edit for --apply), CLOUDFLARE_ACCOUNT_ID (optional when the token
 * sees one account).
 */
import { DEFAULT_LIVE_ARCHIVE_BUCKET, LIVE_RAW_DELETE_RULE_ON, LIVE_RAW_KEPT_DAYS, LIVE_RAW_PREFIXES, LIVE_TRIP_RECORD_PREFIX } from '../../shared/rules/live';
import { LIVE_ARCHIVE_TRIP_FEEDS } from '../../shared/liveArchiveFeeds';

const DAY_SEC = 86400;
export const LIVE_RAW_RULE_ID = 'live-raw-retention';

export interface LifecycleRule {
  id: string; enabled: boolean; conditions?: { prefix?: string };
  deleteObjectsTransition?: { condition: { type: string; maxAge?: number; date?: string } };
  abortMultipartUploadsTransition?: { condition: { type?: string; maxAge?: number } };
}

/** Every raw prefix: the recorder's fixed ones and one `<slug>/` per v1 trip-update feed. */
export function liveRawPrefixes(): string[] {
  return [...new Set([...LIVE_RAW_PREFIXES, ...LIVE_ARCHIVE_TRIP_FEEDS.map(f => `${f.slug}/`)])].sort();
}

/** The rule for one raw prefix: delete every object under it LIVE_RAW_KEPT_DAYS after it was written. */
export function liveRawRule(prefix: string): LifecycleRule {
  return { id: `${LIVE_RAW_RULE_ID}-${prefix.replace(/\/$/, '')}`, enabled: true, conditions: { prefix }, deleteObjectsTransition: { condition: { type: 'Age', maxAge: LIVE_RAW_KEPT_DAYS * DAY_SEC } } };
}

/** The delete rules the bucket should have: one per raw prefix while the delete rule is on, none while it is paused. */
export const wantedRules = (on: boolean = LIVE_RAW_DELETE_RULE_ON): LifecycleRule[] => (on ? liveRawPrefixes().map(liveRawRule) : []);

/** Whether a rule with this prefix could delete a key under `target` ('' is the whole bucket). */
const reaches = (rulePrefix: string | undefined, target: string) => target.startsWith(rulePrefix ?? '') || (rulePrefix ?? '').startsWith(target);

/** Null when the rules are what they should be; otherwise what is wrong, in one line. */
export function lifecycleMismatch(rules: readonly LifecycleRule[], on: boolean = LIVE_RAW_DELETE_RULE_ON): string | null {
  const deletes = rules.filter(r => r.enabled && r.deleteObjectsTransition);
  const days = (r: LifecycleRule) => r.deleteObjectsTransition!.condition.maxAge != null ? r.deleteObjectsTransition!.condition.maxAge / DAY_SEC : null;
  const touching = deletes.find(r => reaches(r.conditions?.prefix, LIVE_TRIP_RECORD_PREFIX));
  if (touching) return `rule ${touching.id} (prefix "${touching.conditions?.prefix ?? ''}") could delete ${LIVE_TRIP_RECORD_PREFIX}, the lasting trip record`;
  const raw = liveRawPrefixes();
  if (!on) {
    const live = deletes.find(r => raw.some(p => reaches(r.conditions?.prefix, p)));
    return live ? `rule ${live.id} deletes raw recordings, but the delete rule is paused (LIVE_RAW_DELETE_RULE_ON is false)` : null;
  }
  for (const p of raw) {
    const r = deletes.find(x => x.conditions?.prefix === p);
    if (!r) return `no rule deletes ${p} after ${LIVE_RAW_KEPT_DAYS} days`;
    if (days(r) !== LIVE_RAW_KEPT_DAYS) return `rule ${r.id} deletes after ${days(r) ?? r.deleteObjectsTransition!.condition.date}; expected ${LIVE_RAW_KEPT_DAYS} days`;
  }
  const other = deletes.find(r => !raw.includes(r.conditions?.prefix ?? ''));
  return other ? `rule ${other.id} deletes prefix "${other.conditions?.prefix ?? ''}", which is not a raw recording prefix` : null;
}

async function main() {
  const { cloudflareClient } = await import('../audit/audit-live-state');
  const apply = process.argv.includes('--apply');
  const { get, account } = await cloudflareClient();
  const path = `/accounts/${account}/r2/buckets/${DEFAULT_LIVE_ARCHIVE_BUCKET}/lifecycle`;
  const rules = (await get<{ rules: LifecycleRule[] }>(path)).result.rules ?? [];
  if (apply) {
    if (!process.env.CLOUDFLARE_API_TOKEN) throw new Error('--apply needs CLOUDFLARE_API_TOKEN (an R2 edit token).');
    // Keep any rule that only aborts unfinished multipart uploads; every delete rule is replaced by the wanted ones.
    const kept = rules.filter(r => !r.deleteObjectsTransition);
    const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ rules: [...kept, ...wantedRules()] }),
      signal: AbortSignal.timeout(30000),
    });
    const body = await res.json() as { success: boolean; errors?: { message: string }[] };
    if (!res.ok || !body.success) throw new Error(`PUT lifecycle: HTTP ${res.status} ${body.errors?.map(e => e.message).join('; ') ?? ''}`);
    const after = (await get<{ rules: LifecycleRule[] }>(path)).result.rules ?? [];
    const problem = lifecycleMismatch(after);
    if (problem) throw new Error(`After the change: ${problem}`);
    console.log(`${DEFAULT_LIVE_ARCHIVE_BUCKET}: lifecycle set (${LIVE_RAW_DELETE_RULE_ON ? `raw recordings kept ${LIVE_RAW_KEPT_DAYS} days` : 'raw delete rule paused'}).`);
    return;
  }
  const problem = lifecycleMismatch(rules);
  if (problem) { console.error(`${DEFAULT_LIVE_ARCHIVE_BUCKET}'s lifecycle disagrees with shared/rules/live.ts: ${problem}.`); process.exit(1); }
  console.log(`${DEFAULT_LIVE_ARCHIVE_BUCKET}: lifecycle is as shared/rules/live.ts says; nothing can delete ${LIVE_TRIP_RECORD_PREFIX}.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
