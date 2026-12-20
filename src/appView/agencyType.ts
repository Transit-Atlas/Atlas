import type { FeedQuality } from '../../shared/feedQuality';
import type { AgencyCatalogEntry } from '../../shared/agencyCatalog';

/**
 * An agency as the app reads it: the catalog entry (shared/agencyCatalog.ts, one home for its fields), with the
 * artifact URL always set, the feed quality typed, and the fields only the app reads.
 */
export interface Agency extends Omit<AgencyCatalogEntry, 'url' | 'feedQuality'> {
  /** Artifact URL on R2. Derived at load time from slug if absent (see getAgencyArtifactUrls). */
  url: string;
  feedQuality?: FeedQuality;
  // Pipeline / source fields (present in the JSON even if not in this UI-focused type)
  feedUrl?: string | null;
  mdbFeedUrl?: string;
  supplementalFeedUrls?: string[];
}
