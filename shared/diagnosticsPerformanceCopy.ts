/**
 * CIV-5532: the words on the Diagnostics Performance page (/internal/diagnostics/performance), kept out of the page as
 * shared/mcpDocsCopy.ts keeps the MCP page's. The page's title and lead come from shared/internalPages.ts.
 */
export const DIAGNOSTICS_PERFORMANCE_COPY = {
  notAvailable: 'Not available',
  ms: (ms: number) => `${ms} ms`,
  kb: (kb: number) => `${kb} KB`,
  reload: 'Reload and measure',
  sections: { page: 'This Page', metrics: 'Timings' },
  metricsIntro: 'Use the reload button for a fresh navigation measurement. These timings are local browser measurements; production also reports Vercel Speed Insights. Good and Rating use Google’s Core Web Vitals thresholds.',
  columns: { value: 'Value', measurement: 'Measurement', note: 'Note', good: 'Good', rating: 'Rating' },
  facts: { mode: 'Mode', agencies: 'Visible agencies', url: 'URL', captured: 'Captured' },
  metrics: {
    ttfb: 'Time to first byte',
    fcp: 'First contentful paint',
    domInteractive: 'DOM interactive',
    domContentLoaded: 'DOMContentLoaded',
    load: 'Page load event',
    loadDetail: 'The browser finished loading the document.',
    lcp: 'Largest contentful paint',
    lcpWaiting: 'Refresh to capture',
    lcpDetail: 'How long the biggest item on the page took to appear, measured while this page is open.',
    inp: 'Interaction to next paint',
    inpWaiting: 'Click or type to capture',
    inpDetail: 'The slowest response to a click, tap or key press on this page so far.',
    cls: 'Cumulative layout shift',
    clsDetail: 'How much the page jumped around while loading, as a score, not a time.',
    appReady: 'App ready',
    catalogReady: 'Agency catalogue ready',
    networkReady: 'Network data ready',
    transfer: 'Document transfer',
  },
} as const;
