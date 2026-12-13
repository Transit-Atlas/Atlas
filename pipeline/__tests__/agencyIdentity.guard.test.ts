import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { visibleSharedFeeds, type FeedConfig } from '../agencyIdentity.js';

// CIV-3282 / #1983: one network under two visible slugs (#621) can't merge again. Split a shared feed with agencyId,
// agencyName or routeTypes, or hide the copy (shows + issueUrl).
const agencyDir = resolve(__dirname, '../../config/agencies');

describe('agency configs (CIV-3282)', () => {
  it('no two visible agencies read the same feed and take the same thing out of it', () => {
    const configs = readdirSync(agencyDir)
      .filter(name => name.endsWith('.json'))
      .map(name => JSON.parse(readFileSync(resolve(agencyDir, name), 'utf8')) as FeedConfig)
      .filter(config => !Array.isArray(config) && typeof config.slug === 'string');
    expect(visibleSharedFeeds(configs).map(group => `${group.slugs.join(' + ')}: ${group.feedUrl}`)).toEqual([]);
  });
});
