import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { peekFeedInfoRow } from '../feedPeek';

// CIV-5604: the archive scripts' one feed_info row reader (was copied in backfill-mdb-history and migrate-gtfs-archive);
// these pin the copies' behaviour: values as written, quotes kept, a nested feed_info found, nulls otherwise.
const zipWith = async (files: Record<string, string>) => {
  const zip = new JSZip();
  for (const [name, text] of Object.entries(files)) zip.file(name, text);
  return zip.generateAsync({ type: 'nodebuffer' });
};

describe('peekFeedInfoRow (CIV-5604)', () => {
  it('reads the first row\'s end date and version, trimmed, quotes kept', async () => {
    expect(await peekFeedInfoRow(await zipWith({ 'feed_info.txt': 'feed_version, feed_end_date\r\n v9 ,20151231\r\nv10,20161231\n' }))).toEqual({ feedExpiry: '20151231', feedVersion: 'v9' });
    expect(await peekFeedInfoRow(await zipWith({ 'feed_info.txt': '"feed_version","feed_end_date"\n"v9","20151231"\n' }))).toEqual({ feedExpiry: null, feedVersion: null });
  });

  it('finds a feed_info.txt inside a folder and reads an empty or missing column as null', async () => {
    expect(await peekFeedInfoRow(await zipWith({ 'gtfs/feed_info.txt': 'feed_end_date,feed_version\n20201231,\n' }))).toEqual({ feedExpiry: '20201231', feedVersion: null });
  });

  it('gives nulls with no feed_info, a header-only file or an unreadable zip', async () => {
    const none = { feedExpiry: null, feedVersion: null };
    expect(await peekFeedInfoRow(await zipWith({ 'stops.txt': 'stop_id\n1\n' }))).toEqual(none);
    expect(await peekFeedInfoRow(await zipWith({ 'feed_info.txt': 'feed_end_date\n' }))).toEqual(none);
    expect(await peekFeedInfoRow(Buffer.from('not a zip'))).toEqual(none);
  });
});
