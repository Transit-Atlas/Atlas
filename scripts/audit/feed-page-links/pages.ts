/**
 * CIV-8131: the agencies whose timetable address changes with each version, and the page that links it. Each page was opened by
 * hand on January 1, 2027. An agency whose site refuses us, or whose newer file was already turned down (Xpress GA, CIV-2110),
 * isn't here.
 */
export interface FeedPage {
  slug: string;
  page: string;
  /** A link to the timetable that doesn't end in ".zip". */
  alsoReads?: string;
  /** Links on the page that were looked at and don't matter: the address, and why. */
  settled?: Readonly<Record<string, string>>;
}

export const FEED_PAGES: readonly FeedPage[] = [
  { slug: 'cat-savannah', page: 'https://catchacat.org/developer-resources/' },
  { slug: 'coast-transit-ms', page: 'https://coasttransit.com/about-cta/about-cta-2/' },
  { slug: 'gold-coast', page: 'https://www.gctd.org/', alsoReads: 'https://www.gctd.org/gtfs/' },
  { slug: 'grtc', page: 'https://www.ridegrtc.com/' },
  { slug: 'max-transit', page: 'https://maxtransit.org/rider-tools/gtfs-information/' },
  {
    slug: 'prince-albert', page: 'https://www.citypa.ca/parking-streets-and-transportation/transit/routes-schedules/',
    settled: { 'https://www.citypa.ca/media/5faedypd/2026-12-08-google-transit-gtfs.zip': 'leaves out Route 8; the city is to be asked whether it has ended (CIV-8131)' },
  },
  {
    slug: 'rts', page: 'https://go-rts.com/rts-data/',
    settled: {
      'https://go-rts.com/wp-content/uploads/2026/08/Fall2026_WeekdayRoutes.zip': 'a map of the routes, not a timetable',
      'https://go-rts.com/wp-content/uploads/2026/08/RTSBusStops_Fall2026.zip': 'a map of the stops, not a timetable',
      'https://go-rts.com/wp-content/uploads/2026/01/RTSGTFS_Spring2026.zip': 'an earlier term',
      'https://go-rts.com/wp-content/uploads/2025/09/RTSGTFS_Fall2025_Update.zip': 'an earlier term',
    },
  },
  { slug: 'st-george', page: 'https://sgcityutah.gov/services/suntran_bus_system/gtfs.php' },
  { slug: 'sttr', page: 'https://www.donneesquebec.ca/recherche/dataset/gtsf/resource/71d94f75-5a36-4789-b581-a21d49dcd5f5' },
  { slug: 'valley-express', page: 'https://www.valleyexpressbus.org/all-routes/' },
  { slug: 'vctc', page: 'https://www.goventura.org/ride-vctc/routes-schedules/' },
];

/** Agencies with a dated address and no page found that links it: named in each report, so they aren't taken for checked. */
export const NO_PAGE_FOUND: readonly string[] = ['brazos'];
