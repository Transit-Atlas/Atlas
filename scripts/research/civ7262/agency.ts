// CIV-7262 study only: the nth agency Live records and analyses, in a fixed order.
import { LIVE_ARCHIVE_SLUGS, RECORDER_SLUGS } from '../../../shared/liveAccess';
console.log([...new Set(['ttc', ...RECORDER_SLUGS])].filter(s => LIVE_ARCHIVE_SLUGS.includes(s))[Number(process.argv[2]) - 1] ?? '');
