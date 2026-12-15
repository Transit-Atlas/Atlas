/// <reference types="vite/client" />

declare const __ATLAS_BUILD_ID__: string;

interface ImportMetaEnv {
  /** CARTO basemap key, public and locked to Atlas's hosts in CARTO's dashboard. */
  readonly VITE_CARTO_BASEMAP_KEY?: string;
  /** CIV-3836: Sentry's address for browser error reports; public by design. Unset means no error reports. */
  readonly VITE_SENTRY_DSN?: string;
  /** CIV-5831: the beta site's own Umami website ID (public, like the public site's). Unset means no Umami on beta. */
  readonly VITE_UMAMI_BETA_WEBSITE_ID?: string;
}

/** CIV-5082: the research drafts from the Atlas-Editorial checkout (scripts/editorialDrafts.ts); empty on a build. */
declare module 'virtual:research-drafts' {
  export const RESEARCH_EDITORIAL_DRAFTS: readonly import('./apps/researchDrafts').EditorialDraft[];
  export const EDITORIAL_DRAFTS_MISSING: boolean;
}
