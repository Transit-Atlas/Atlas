/** Dev server only: every area config (config/areas), for the page dev-data loaders. Never in a production build. */
import type { AreaConfig } from '../../shared/areas';

// From src/pages the repo's config/areas is two levels up. Files starting with "_" (_unassigned.json) are not areas:
// the build's other readers (scripts/prerender-routes.ts and the shared tests) skip them too.
export const DEV_AREA_CONFIGS: AreaConfig[] = Object.values(
  import.meta.glob(['../../config/areas/*.json', '!../../config/areas/_*.json'], { eager: true, import: 'default' }) as Record<string, AreaConfig>,
);
