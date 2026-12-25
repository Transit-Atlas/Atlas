// CIV-7398 study only: the nth agency Live records, and the first and last day saved for it: "<slug> <first> <last> <days saved>".
import { ListObjectsV2Command } from '@aws-sdk/client-s3';
import { LIVE_ARCHIVE_SLUGS, RECORDER_SLUGS } from '../../../shared/liveAccess';
import { liveArchiveClient } from '../../../shared/liveArchive';
import { DEFAULT_LIVE_ARCHIVE_BUCKET, LIVE_TRIP_RECORD_PREFIX } from '../../../shared/rules/live';
const slug = [...new Set(['ttc', ...RECORDER_SLUGS])].filter(s => LIVE_ARCHIVE_SLUGS.includes(s))[Number(process.argv[2]) - 1];
if (!slug) process.exit(0);
const client = liveArchiveClient();
if (!client) throw new Error('no read keys');
const r = await client.send(new ListObjectsV2Command({ Bucket: DEFAULT_LIVE_ARCHIVE_BUCKET, Prefix: `${LIVE_TRIP_RECORD_PREFIX}${slug}/` }));
if (r.IsTruncated) throw new Error('more than 1,000 saved days');
const days = (r.Contents ?? []).map(o => /(\d{4}-\d{2}-\d{2})\.json\.gz$/.exec(o.Key ?? '')?.[1]).filter((d): d is string => !!d).sort();
console.log(slug, days[0] ?? '-', days.at(-1) ?? '-', days.length);
