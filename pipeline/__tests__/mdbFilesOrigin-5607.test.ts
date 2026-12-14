import { describe, expect, it } from 'vitest';
import { MDB_DATED_SNAPSHOT_RE, MDB_FILES_FEED_ID_RE, MDB_FILES_ORIGIN, mdbLatestZipUrl } from '../mdbApi.js';
import { isDatedMobilityDatabaseSnapshot, mobilityDatabaseLatestUrl } from '../feedSourceCandidates.js';
import { mdbFeedIdOf } from '../history-v2-fetch-pinned.js';

// CIV-5607: the file-host origin and regexes were typed out in seven places; the shared ones are the same patterns.
describe('Mobility Database file host (one origin, one dated-snapshot regex)', () => {
  it('builds the same regexes the files typed out', () => {
    expect(MDB_DATED_SNAPSHOT_RE.source).toBe(/^https:\/\/files\.mobilitydatabase\.org\/([^/]+)\/\1-\d+\/\1-\d+\.zip$/.source);
    expect(MDB_FILES_FEED_ID_RE.source).toBe(/files\.mobilitydatabase\.org\/(mdb-\d+)\//.source);
    expect(MDB_DATED_SNAPSHOT_RE.flags).toBe('');
    expect(MDB_FILES_ORIGIN).toBe('https://files.mobilitydatabase.org');
    expect(mdbLatestZipUrl('mdb-94')).toBe('https://files.mobilitydatabase.org/mdb-94/latest.zip');
  });

  it('keeps the readers\' answers', () => {
    const dated = 'https://files.mobilitydatabase.org/mdb-94/mdb-94-202601010000/mdb-94-202601010000.zip';
    expect(isDatedMobilityDatabaseSnapshot(dated)).toBe(true);
    expect(isDatedMobilityDatabaseSnapshot('https://files.mobilitydatabase.org/mdb-94/latest.zip')).toBe(false);
    expect(mobilityDatabaseLatestUrl(dated)).toBe('https://files.mobilitydatabase.org/mdb-94/latest.zip');
    expect(mobilityDatabaseLatestUrl('https://storage.googleapis.com/mdb-latest/us-ny-x-gtfs-1234.zip')).toBe('https://files.mobilitydatabase.org/mdb-1234/latest.zip');
    expect(mobilityDatabaseLatestUrl('https://example.org/gtfs.zip')).toBeNull();
    expect(mdbFeedIdOf({ feedUrl: 'https://files.mobilitydatabase.org/mdb-732/latest.zip' })).toBe('mdb-732');
    expect(mdbFeedIdOf({ feedUrl: 'https://example.org/gtfs.zip' })).toBeNull();
  });
});
