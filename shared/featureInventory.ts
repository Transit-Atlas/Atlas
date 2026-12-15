/**
 * CIV-5327 (Ryan: "I wonder if we should come up with a temporary page of features then from there we can basically decide
 * where/how they appear", "I feel like this is getting very chaotic and disorganized"): every Atlas feature once, with its
 * one-line benefit, its one home page and the other pages that give only that line and a link. Strategy's placement plan
 * (2026-12-12, on CIV-5327) sets `home` and `also`; `today` is where page copy describes each feature now (a sweep of main,
 * 2026-12-12). The /internal/features page renders this file, and product pages are to read their lines from it later, so
 * a feature is worded in one place only.
 *
 * Ryan (2026-12-12, pick 1): "have a sinlge page where we have for example the title for each feature then can have either
 * one (or even multiple different ways) we speak/describe each feature". `short` and `long` are Editorial's (CIV-5325),
 * null until written; FEATURE_WAYS (below) holds every wording the pages show today, which pages read from here.
 */
import { DAY_TYPES, dayInSentence, type DayType } from './dayTypes';
import { PUBLIC_TIER_MAXES } from './config';
import { PERIOD_IN_SENTENCE, PERIOD_WORD } from './periodWords';
import { PERIOD_LABELS, TIME_PERIODS, type PeriodKey } from './rules/periods';
import { hourRange } from './timeText';
import { headwayEvery } from './headwayText';
import { joinList } from './overflowText';
import { longDate } from './dateText';
import { FEATURE_NAMES } from './pageNames';
import { LATE_ABOVE_MIN } from './rules/live';
import { MIN_HISTORY_DISTINCT_YEARS } from './historyEligibility';
import { PAGE_NAMES, PRODUCT_NAMES } from './pageNames';
import { BETA_TAG } from './siteMode';
import { ABOUT_PATH, CHANGELOG_PATH, DOCS_PATH, HOME_PATH, LIVE_PRODUCT_PATH, MCP_PRODUCT_PATH, PLANNERS_PATH, RESEARCHERS_PATH, STUDIO_PRODUCT_PATH } from './rules/paths';

/** The pages a feature can be described on, each with its own name and address. */
export const FEATURE_PAGES = {
  map: { name: PAGE_NAMES.map, path: HOME_PATH },
  about: { name: PAGE_NAMES.aboutPage, path: ABOUT_PATH },
  planners: { name: PAGE_NAMES.planners, path: PLANNERS_PATH },
  researchers: { name: PAGE_NAMES.researchers, path: RESEARCHERS_PATH },
  live: { name: PAGE_NAMES.liveProduct, path: LIVE_PRODUCT_PATH },
  studio: { name: PAGE_NAMES.studioProduct, path: STUDIO_PRODUCT_PATH },
  mcp: { name: PAGE_NAMES.aiAssistant, path: MCP_PRODUCT_PATH },
  docs: { name: PAGE_NAMES.docs, path: DOCS_PATH },
  whatsNew: { name: PAGE_NAMES.whatsNew, path: CHANGELOG_PATH },
  footer: { name: 'Footer', path: null },
} as const;

export type FeaturePage = keyof typeof FEATURE_PAGES;

/** Who can see the feature today. */
export type FeatureState = 'public' | 'beta' | 'dev' | 'off' | 'draft';

/** Whether readers can use the feature today (public or in beta). */
export const isPublicFeature = (state: FeatureState): boolean => state === 'public' || state === 'beta';

export interface Feature {
  key: string;
  /** The feature's working name, as Strategy's inventory gives it. */
  name: string;
  /** Editorial's one-line version (CIV-5325); null until written. */
  short: string | null;
  /** Editorial's longer version (CIV-5325); null until written. */
  long: string | null;
  state: FeatureState;
  /** Pages whose copy describes it today. */
  today: readonly FeaturePage[];
  /** The plan's one home page, the only one with the full description; null where the plan gives it none. */
  home: FeaturePage | null;
  /** Why it has no home page, or a home only for now. */
  homeNote?: string;
  /** Pages that give only the benefit line and a link. */
  also: readonly FeaturePage[];
  /** Strategy's note on the plan, where it has one. */
  note?: string;
}

export const FEATURES_INVENTORY: readonly Feature[] = [
  { key: 'frequencyMap', name: 'Frequency map', short: 'See every agency’s routes together, and how often each is scheduled to run.', long: 'Routes from different agencies share the same colours for the same frequency, so service doesn’t change its look at an agency’s border. A frequent route in one place reads the same as in the next.', state: 'public', today: ['about', 'planners', 'docs', 'whatsNew', 'footer'], home: 'about', homeNote: 'The map has no product page, so About describes it.', also: ['planners', 'researchers'] },
  { key: 'dayTimeMaps', name: 'Day and time-of-day maps', short: `Step through the day, from the ${PERIOD_WORD.amPeak} to ${PERIOD_WORD.overnight}, and see where service thins out.`, long: `Switch between ${joinList(DAY_TYPES.map(dayInSentence))}, then pick a time of day, from the ${PERIOD_WORD.amPeak} to ${PERIOD_WORD.overnight}.`, state: 'public', today: ['about', 'planners', 'docs'], home: 'about', also: ['planners'] },
  { key: 'frequencyFilter', name: 'Frequency filter', short: 'Show only the routes that meet your frequency standard.', long: 'Set a frequency and only the routes scheduled to meet it stay on the map, whichever agency runs them. Where the frequent network breaks or stops short shows up across agency lines.', state: 'public', today: ['planners', 'docs', 'whatsNew'], home: 'about', also: ['planners'] },
  { key: 'compare', name: 'Compare', short: 'Show a weekday against a Sunday, or one city against another.', long: 'Pick a city, a day and a time of day for the left and right maps separately. Every agency in each place sits on one scale, so differences in how often routes are scheduled to run show up at a glance.', state: 'public', today: ['planners', 'researchers', 'docs', 'whatsNew'], home: 'about', also: ['researchers'], note: 'Pages say "desktop" on one and "desktop and tablet" on another: one wording.' },
  { key: 'routeCard', name: 'Route card (hourly chart, branches)', short: 'Open a route to see how often it’s scheduled to run through the day, with each branch on its own row.', long: 'Where a route splits, each branch gets its own row and colour. A frequent shared stretch can’t hide a thin branch.', state: 'public', today: ['planners', 'docs', 'whatsNew'], home: 'about', also: ['planners'] },
  { key: 'stopCard', name: 'Stop card', short: 'Open a stop to list its routes and how often each runs there.', long: 'Each route’s figure is for that stop, at the day and time of day you picked. A route can be scheduled more or less often at one stop than across its length.', state: 'public', today: ['docs'], home: 'about', also: [] },
  { key: 'agencyPages', name: 'Agency and area pages', short: 'Open an agency or area page to see how often its routes are scheduled to run.', long: 'Each agency page lists its routes with how often they’re scheduled to run. An area page puts the agencies in a metro area side by side, so you can look past one agency’s border.', state: 'public', today: ['planners', 'docs', 'whatsNew', 'footer'], home: 'about', also: ['footer'] },
  { key: 'mapExport', name: 'Map image export and share links', short: 'Share a view, or save the map with its source and date.', long: 'The link opens the same view with the latest schedules. The image carries its source and date, so it can go straight into a report.', state: 'public', today: ['planners', 'researchers', 'docs', 'whatsNew'], home: 'about', also: ['planners', 'researchers'] },
  { key: 'settings', name: 'Settings (display, route visibility)', short: 'Set what the map shows, and it stays set between visits.', long: 'Keep the map key on screen and show or hide groups of routes, such as part-time routes.', state: 'public', today: [], home: null, homeNote: 'In the map only.', also: [] },
  { key: 'betaMapItems', name: 'On-demand zones, section colours and other beta map items', short: 'Map on-demand service as an area, not a line.', long: 'Sections of a route take their own colour for how often they’re scheduled to run, so a route that’s frequent in one stretch and thin in another shows both. Zones add the ground that on-demand service covers.', state: 'beta', today: ['docs', 'whatsNew'], home: null, homeNote: 'None until public.', also: [] },
  { key: 'devMapItems', name: 'Nearby routes, part-period lines, context layer', short: 'Check which routes are close to a stop, and who lives around them.', long: 'A stop’s card lists the routes at other close stops, with how far each is. Shade the map by population density or median household income to compare service with where people live.', state: 'dev', today: ['docs'], home: null, homeNote: 'None until public.', also: [] },
  { key: 'history', name: 'History', short: 'Map a network as it was scheduled in past years.', long: `Each agency shown has at least ${MIN_HISTORY_DISTINCT_YEARS} years of schedules. Open a route to chart its frequency year by year.`, state: 'beta', today: ['researchers', 'mcp', 'docs', 'whatsNew'], home: 'researchers', homeNote: 'For now: History has no product page. An About card later.', also: [] },
  { key: 'liveMap', name: 'Live map', short: 'See where vehicles are right now, for agencies with live positions.', long: 'Each position comes from the agency’s own live feed, with the stop a vehicle last passed and its next stop.', state: 'off', today: ['live', 'planners', 'mcp', 'docs', 'footer'], home: 'live', also: ['about', 'planners'] },
  { key: 'bunching', name: 'Bunching and gaps', short: 'Find the stops and hours where vehicles run close together and long gaps follow.', long: 'Two vehicles together leave a long gap behind them. On routes with live recordings, see the stops and hours where this happens most.', state: 'off', today: ['live'], home: 'live', also: ['planners'] },
  { key: 'lateness', name: 'Weekly lateness reports', short: 'See how many trips ran late this week, and where.', long: `For routes with live recordings, see this week against last week, the hours with the most late trips and the stops where trips most often fall behind. A trip is late when it’s more than ${LATE_ABOVE_MIN} min behind schedule.`, state: 'off', today: ['live', 'planners'], home: 'live', also: ['planners'], note: 'Pitched differently on Planners, Live, Studio and Studio’s About text today.' },
  { key: 'fleet', name: 'Fleet', short: 'Find out how many vehicles a route needs to run more often.', long: 'Pick a route and a time of day to see the vehicles it runs now and for each step up in frequency. Routes that share vehicles are counted together.', state: 'dev', today: ['studio', 'planners', 'mcp'], home: 'studio', also: ['planners'], note: 'Four names today ("Vehicles Needed at Every Frequency", "Fleet", "buses needed", "Vehicles needed"): "Fleet" everywhere.' },
  { key: 'schedules', name: 'Schedules', short: 'See what a schedule change does to each route.', long: 'Compare two schedules route by route, for frequency, trip count, first and last trip and trip time, with the biggest changes first.', state: 'dev', today: ['studio', 'planners'], home: 'studio', also: ['planners'], note: '"Before and After a Schedule Change" goes; "Schedules", as the Studio tab.' },
  { key: 'slowest', name: 'Slowest stretches', short: 'Find the stretches of a route where vehicles move slowest.', long: 'Find the stretches where a route’s vehicles slow down, and the times of day it happens. Every speed comes from trips recorded live.', state: 'dev', today: ['studio'], home: 'studio', also: ['planners'] },
  { key: 'status', name: 'Status (coverage)', short: 'Find out which agencies have which data.', long: 'Before you rely on a figure, look up the agency. The table shows its History years, its Live recordings and its AI tool support.', state: 'dev', today: [], home: null, homeNote: 'Internal only.', also: [] },
  { key: 'mcp', name: PRODUCT_NAMES.mcp, short: 'Ask your AI tool how often a route is scheduled to run, the way you’d ask a colleague.', long: 'Answers use the same published schedules as the map. You see each figure with its hours and source, so you can check it.', state: 'dev', today: ['mcp', 'about', 'studio', 'footer'], home: 'mcp', also: ['about', 'studio', 'researchers'], note: 'Studio’s AI card becomes a one-line link here.' },
  { key: 'stories', name: 'Research stories (Night, Frequent Service, drafts)', short: 'Read short studies of transit service, one question at a time.', long: 'Each study begins with one question, such as how much service is scheduled overnight. The answer comes with dated figures and the source of each, ready to check against your own agency.', state: 'draft', today: ['about', 'footer'], home: null, homeNote: 'Research, once published.', also: [] },
  { key: 'support', name: 'Docs, What’s New, Report a problem, Request a demo', short: 'Get help, see what’s new and reach us.', long: `The ${PAGE_NAMES.docs} explain how each figure is worked out, and ${PAGE_NAMES.whatsNew} lists what’s changed. You can report a problem from the map, and request a demo from each product page.`, state: 'public', today: ['docs', 'whatsNew', 'footer', 'planners', 'researchers', 'live', 'studio', 'mcp'], home: null, homeNote: 'Their own places.', also: [] },
];

/**
 * CIV-5327 picks 2 and 3 (Ryan, 2026-12-12: "1", then "The same for researchers too right and 1"): For Transit Planners and
 * For Researchers list jobs, each linking to the feature's home, in place of feature cards. Editorial's words (CIV-5325),
 * waiting on Ryan's OK.
 */
export type PageJob = { text: string; feature: Feature['key'] };
export const PAGE_JOBS = {
  planners: [
    { text: 'Spot routes that fall short of your frequency standard', feature: 'frequencyFilter' },
    { text: 'See what a schedule change does, route by route', feature: 'schedules' },
    { text: 'Work out how many vehicles a higher frequency needs', feature: 'fleet' },
    { text: 'Find where a route loses the most time', feature: 'slowest' },
    { text: 'Compare this week’s late trips with last week’s', feature: 'lateness' },
    { text: 'Ask your own AI tool how often a route is scheduled to run', feature: 'mcp' },
  ],
  researchers: [
    { text: 'Look back at how a network was scheduled in earlier years', feature: 'history' },
    { text: 'Set one city’s scheduled service against another’s on the same scale', feature: 'compare' },
    { text: 'Save a map image that names its source and date, ready to cite', feature: 'mapExport' },
    { text: 'Ask your AI tool for figures that name their hours and source', feature: 'mcp' },
  ],
} as const satisfies Partial<Record<FeaturePage, readonly PageJob[]>>;

/** Words on the /internal/features page (dev only). */
export const FEATURE_INVENTORY_COPY = {
  title: PAGE_NAMES.roadmap,
  card: 'Every feature, where it shows today and where the plan puts it.',
  lead: 'Every Atlas feature once, with its short and long versions and every way the site words it today, side by side, each with the pages that show it. Then the cards on each page, in order.',
  columns: { feature: 'Feature', state: 'Who sees it', today: 'Described today on', home: 'Plan: home', also: 'Plan: line and link on' },
  short: 'Short version',
  long: 'Long version',
  ways: 'Worded today',
  usedOn: 'Shown on',
  noWays: 'No page card words this feature yet.',
  pageCards: 'Cards on each page, in order',
  sizes: { full: 'Full cards', mini: 'Mini cards', crop: 'with a crop of the picture', none: 'with no picture' },
  states: { public: 'Public', beta: BETA_TAG, dev: 'Dev only', off: 'Off', draft: 'Draft' } satisfies Record<FeatureState, string>,
  notWritten: 'Editorial writes this',
  /** CIV-5325 (manager, 2026-12-13): every feature has copy; one not yet public says so beside its name. */
  notPublic: 'Not public yet',
  /** CIV-5391: the drafted versions not used, kept to look at. */
  otherVersions: 'Other versions (not used)',
  noPage: 'None',
  jobs: 'Jobs on the audience pages',
  jobLinksTo: 'links to',
  /** CIV-5325 (Ryan, 2026-12-14): product-page lines he flagged, with today's wording and drafted versions, the first recommended. */
  productLines: 'Lines on the product pages',
  today: 'Today',
  versions: 'Versions, the first recommended',
  /** CIV-5551: the copy panel's other scored wordings, each with the reason it was not picked. */
  cardLines: 'Other wordings the copy panel scored',
  cardLinesLead: 'Each line the panel settled, with the wordings it scored well and why each was not picked. What a page shows is the line in the file named under each id.',
} as const;

/** A page's name, for the inventory's lists. */
export const featurePageName = (page: FeaturePage): string => FEATURE_PAGES[page].name;

// ---- Each feature's wording, as the pages show it today (CIV-5327) ----

/** One feature card's words: a title of about five words (title case) and two sentences that never name Atlas. */
export type FeatureCardCopy = { title: string; text: string; /** Shows the Beta tag beside the title. */ beta?: boolean; /** A word in `text` shown in italics, as Ryan wrote it. */ emphasis?: string;
  /** CIV-5712 (Ryan, 2026-12-14: "If we want to say that, then we should show it"): a real question and its answer, shown as asked and answered, never narrated. */
  exchange?: { question: string; answer: string } };

/** The schedule end date Atlas's answer quoted in the AI assistant page's example (TTC, November 28, 2026). */
const AI_EXAMPLE_SCHEDULE_END = '20261221';
/** The example question, asked once on the Ask card and quoted on the Real Answer card. */
export const AI_EXAMPLE_QUESTION = 'How often does the 504 run on Sunday mornings?';
/** Atlas's answer on November 28, 2026 (hosted MCP, route_frequency TTC 504, AI_EXAMPLE_WINDOW below). A dated quote, not a live figure. */
export const AI_EXAMPLE_ANSWER = `The first trip leaves at 7:37 AM, and from 9 AM each branch runs every 10 minutes, with a streetcar every 5 minutes on the busiest part of the route, from the schedule valid through ${longDate(AI_EXAMPLE_SCHEDULE_END)}.`;

/** The hours Atlas's answer was asked for (route_frequency TTC 504, Sunday, 8 AM–12 PM): the question's "Sunday mornings". */
export const AI_EXAMPLE_WINDOW = { day: 'Sunday', startHour: 8, endHour: 12 } as const satisfies { day: DayType; startHour: number; endHour: number };

/**
 * CIV-5839: the maps the Ask card's picture draws for the example, and its label. Every shared period the question's hours
 * touch (AM peak and Midday for 8 AM–12 PM), so the drawn hours cover the whole question and the answer's 7:37 AM first trip;
 * two periods draw as Compare's split, one map each. The label names them with their hours ("Sunday · AM peak and Midday,
 * 6 AM–3 PM").
 */
export const AI_EXAMPLE_MAP_PERIODS: readonly PeriodKey[] = TIME_PERIODS
  .filter(p => p.startHour < AI_EXAMPLE_WINDOW.endHour && p.endHour > AI_EXAMPLE_WINDOW.startHour)
  .map(p => p.key);
const exampleMapHours = TIME_PERIODS.filter(p => AI_EXAMPLE_MAP_PERIODS.includes(p.key));
export const AI_EXAMPLE_MAP_LABEL = `${AI_EXAMPLE_WINDOW.day} · ${joinList(AI_EXAMPLE_MAP_PERIODS.map(k => PERIOD_LABELS[k]))}, ${hourRange(exampleMapHours[0].startHour, exampleMapHours[exampleMapHours.length - 1].endHour)}`;

/** CIV-5712: the example as it reads in a chat, the question and Atlas's answer as given (one source: the two lines above). */
export const AI_EXAMPLE_EXCHANGE = { question: AI_EXAMPLE_QUESTION, answer: AI_EXAMPLE_ANSWER } as const;

/** The For Transit Planners comparison card, also Studio's Schedules card (reused, never retyped). */
const SCHEDULES_PLANNERS: FeatureCardCopy = { title: `Compare Two ${PAGE_NAMES.studioSchedules}, Route by Route`, text: 'Compare two schedules route by route, for frequency, trips, first and last trips and trip time. The routes that changed most come first.', beta: true };
/** CIV-4287: Ryan wrote this card's text and approved it word for word on 2026-12-07, with "existing" in italics; the title is Editorial's (CIV-4406). Also Studio's AI card. */
const MCP_HOSTED: FeatureCardCopy = { title: 'Works with Your AI Tools', text: 'Add Atlas to your existing workplace AI solutions and better understand your data in minutes.', emphasis: 'existing' };

/**
 * Every way a feature is worded on the site today, by feature, then by the page card that shows it (CIV-5327, Ryan: "have a
 * sinlge page where we have for example the title for each feature then can have either one (or even multiple different
 * ways) we speak/describe each feature"). Moved here unchanged from noticeCopy/marketingCards.ts, whose page copies now
 * read them; which pages show each one is worked out from those readers (featurePageCards.ts), never listed here.
 */
export const FEATURE_WAYS = {
  frequencyMap: {
    planners: { title: 'Check Routes Against Your Standard', text: 'Every route is coloured by how often it’s scheduled to run. Pick a frequency and only the routes that meet it stay on the map, so what drops off shows where your own standard isn’t met.' },
  },
  dayTimeMaps: {
    // Ryan: "Probably need to be edited later ngl"; the text is unchanged for now.
    planners: { title: 'Test Your Standard by Day and Time', text: `Set your own frequency standard, then check it on ${joinList(DAY_TYPES.map(day => `a ${dayInSentence(day)}`), { conjunction: 'or' })} at any time of day. Routes that fall short drop off the map, and any route opens an hour-by-hour chart of its schedule.` },
  },
  compare: {
    researchers: { title: 'Compare Places on One Scale', text: 'Put two maps side by side, each with its own place, day and time of day. Every agency reads on the same scale, so one city’s scheduled service sits next to another’s, or a weekday next to a Sunday.' },
  },
  agencyPages: {
    planners: { title: 'Every Agency on One Map', text: 'Transit doesn’t stop at an agency’s border, and neither does the map. See every agency’s routes together, or filter to just one.' },
  },
  mapExport: {
    planners: { title: 'Share What You Find', text: 'Send a link that opens the same view with the latest schedules. Or export a map image with its source and date, ready for a slide deck or a report.' },
    researchers: { title: 'Maps You Can Cite', text: 'Every saved map names its source and date, so it’s ready to cite. A link opens the same view with the latest schedules.' },
  },
  history: {
    researchers: { title: 'How Service Changed, Year by Year', text: `Past schedules are kept as dated snapshots, at least ${MIN_HISTORY_DISTINCT_YEARS} years for each agency shown, so a study of service growth or cuts can start from what was scheduled. Pick a year to map an agency’s routes as they were scheduled then, and open any route to see its frequency over the years.`, beta: true },
  },
  liveMap: {
    live: { title: 'Where Vehicles Are Right Now', text: 'The map shows each vehicle from the agency’s own live data, with the stop it just passed and the next one. Open a route to see how far apart its vehicles are.' },
  },
  bunching: {
    live: { title: 'Bunching and Long Gaps', text: 'Live shows where two vehicles run together and where a long gap opens behind them. People wait longest in those gaps, so that is where service feels worst.' },
  },
  lateness: {
    planners: { title: 'Find Where Routes Run Late', text: 'Where vehicles are recorded live, each route’s page shows where trips start running late and which stops run late most often. It also shows how this week compares with last.', beta: true },
    live: { title: 'How a Route Did This Week', text: `Each route’s page shows how many trips ran late this week against last week, and at which hours. Late means more than ${LATE_ABOVE_MIN} minutes behind schedule.` },
  },
  fleet: {
    planners: { title: 'How Many Vehicles a Route Needs', text: 'Choose a route and a time of day, then see the vehicles it runs now and the vehicles a higher frequency would need. Routes that share vehicles are counted together.', beta: true },
    studio: { title: PAGE_NAMES.studioVehicles, text: 'Pick a route and a time of day to see how many vehicles it runs now, and how many it would need to run more often. Routes that share vehicles are counted together.' },
  },
  schedules: {
    planners: SCHEDULES_PLANNERS,
    studio: { title: PAGE_NAMES.studioSchedules, text: SCHEDULES_PLANNERS.text },
  },
  slowest: {
    studio: { title: 'Slowest Stretches', text: `See where a route’s vehicles slow down, stretch by stretch and by time of day, from the trips ${PAGE_NAMES.liveProduct} has recorded.` },
  },
  mcp: {
    // CIV-5712: the example question shows under the text as asked (exchange), so the text no longer quotes it inline.
    mcpAsk: { title: 'Ask in Your Own Words', text: 'Ask the AI tool you already use, the way you’d ask a colleague. The answer gives the figures with the hours they cover and where they come from.' },
    // Atlas's answer on November 28, 2026 (hosted MCP, route_frequency TTC 504, AI_EXAMPLE_WINDOW below). A dated quote, not a live figure.
    // CIV-5712 (Ryan: "If we want to say that, then we should show it"): the answer itself, shown with its question.
    mcpExample: { title: 'A Real Answer', text: AI_EXAMPLE_ANSWER, exchange: AI_EXAMPLE_EXCHANGE },
    // CIV-5225 (Editorial, 2026-12-12, CIV-4304 rule; Ryan on "Where Atlas has the data" and "Where Atlas records live
    // positions": "this is bad editorial"): the limits name the agencies each product covers, not a place Atlas is.
    mcpCovers: { title: 'What You Can Ask', text: `How often each route runs at each time of day, and the routes near a corner or station. For some agencies, the answers also give the vehicles a route needs. For the agencies ${FEATURE_NAMES.history} covers, they show how a route has changed over the years, and for the agencies ${PAGE_NAMES.liveProduct} covers, where vehicles are running close together or far apart right now.` },
    // CIV-4287: Ryan wrote this card's text and approved it word for word on 2026-12-07, with "existing" in italics; the title
    // is Editorial's, with no install or download angle (CIV-4406).
    mcpHosted: MCP_HOSTED,
    mcpPrivacy: { title: 'Your Questions', text: 'We keep the questions asked through the tool, and delete yours if you ask.' },
    // CIV-4287, Ryan 2026-12-05 on this card: "only claude/" (the help pages cover every AI app). Not asked for: the new words.
    about: { title: 'Use Atlas in Your Own AI Tools', text: 'Ask the AI tool you already use how often a route runs and get figures from the same published schedules as the map.', link: 'See how it works' },
    // CIV-4633: the same card as the AI page's, so the same title.
    studio: { title: MCP_HOSTED.title, text: MCP_HOSTED.text, emphasis: MCP_HOSTED.emphasis },
  },
} satisfies Partial<Record<string, Record<string, FeatureCardCopy & { link?: string }>>>;

type WayKey<F extends keyof typeof FEATURE_WAYS> = keyof (typeof FEATURE_WAYS)[F] & string;
/** One card on a page: the feature, which of its wordings, and the picture beside it (an asset name), if any. */
export type PageCard = { [F in keyof typeof FEATURE_WAYS]: { feature: F; way: WayKey<F>; picture?: string } }[keyof typeof FEATURE_WAYS];

/**
 * CIV-5327 (Ryan: "this is what i mean abt centralizjng how we approach the cards on each page and what cards are on each
 * page and being dynamic"): the feature cards each page shows, in order. Pages render these, never a list of their own.
 */
export const PAGE_CARDS = {
  about: [{ feature: 'mcp', way: 'about' }],
  planners: [
    { feature: 'frequencyMap', way: 'planners', picture: 'card-frequency' },
    { feature: 'dayTimeMaps', way: 'planners', picture: 'card-dayweek' },
    { feature: 'agencyPages', way: 'planners', picture: 'card-agency' },
    { feature: 'schedules', way: 'planners' },
    { feature: 'fleet', way: 'planners' },
    { feature: 'lateness', way: 'planners' },
    { feature: 'mapExport', way: 'planners', picture: 'card-export' },
  ],
  researchers: [
    { feature: 'history', way: 'researchers' },
    { feature: 'compare', way: 'researchers', picture: 'card-compare' },
    { feature: 'mapExport', way: 'researchers', picture: 'card-cite' },
  ],
  live: [
    { feature: 'liveMap', way: 'live' },
    { feature: 'bunching', way: 'live' },
    { feature: 'lateness', way: 'live' },
  ],
  studio: [
    { feature: 'fleet', way: 'studio' },
    { feature: 'schedules', way: 'studio' },
    { feature: 'slowest', way: 'studio' },
    // CIV-5327 (manager, 2026-12-12): Studio's Live card, Live's own wording, after Slowest Stretches.
    { feature: 'lateness', way: 'live' },
    { feature: 'mcp', way: 'studio' },
  ],
  mcp: [
    { feature: 'mcp', way: 'mcpAsk', picture: 'card-mcp-ask' },
    { feature: 'mcp', way: 'mcpCovers', picture: 'card-mcp-covers' },
    { feature: 'mcp', way: 'mcpHosted' },
    { feature: 'mcp', way: 'mcpPrivacy' },
  ],
} as const satisfies Partial<Record<FeaturePage, readonly PageCard[]>>;

/** A page's card size: full cards, or Mini cards showing a crop of the picture or none (CIV-5116, Ryan's pick). */
export type PageCardSize = { size: 'full' } | { size: 'mini'; picture: 'crop' | 'none' };

/** Each page's card size (CIV-5116): About is Mini with no picture for now; UX is building the crop option. */
export const PAGE_CARD_SIZE = {
  about: { size: 'mini', picture: 'none' },
  planners: { size: 'full' },
  researchers: { size: 'full' },
  live: { size: 'full' },
  studio: { size: 'full' },
  mcp: { size: 'full' },
} as const satisfies Record<keyof typeof PAGE_CARDS, PageCardSize>;

/** A card's words. */
export const cardWords = (card: PageCard): FeatureCardCopy & { link?: string } =>
  (FEATURE_WAYS[card.feature] as Record<string, FeatureCardCopy & { link?: string }>)[card.way];

/** The pages that show a feature's wording, from PAGE_CARDS. */
export const pagesShowingWay = (feature: string, way: string): FeaturePage[] =>
  (Object.entries(PAGE_CARDS) as [FeaturePage, readonly PageCard[]][]).filter(([, cards]) => cards.some(c => c.feature === feature && c.way === way)).map(([p]) => p);

/**
 * CIV-5391 (Ryan, 2026-12-13: "I think 1 but dont delete the other options bc i might wanna see them anyway"): the other
 * versions drafted with the Claude API (Sonnet 5.5, one call per feature) and not picked, kept so /internal/features can show
 * them. Editorial picked each feature's wording above, keeping the current one where a draft overclaimed, was vague or
 * ran past two sentences.
 */
export const FEATURE_OTHER_VERSIONS: Partial<Record<string, readonly { short: string; long: string }[]>> = {
  frequencyMap: [
    { short: 'Map routes by how often they are scheduled to run.', long: `Colour shows the scheduled gap between trips, from ${headwayEvery(PUBLIC_TIER_MAXES[0])} to less often than ${headwayEvery(PUBLIC_TIER_MAXES[PUBLIC_TIER_MAXES.length - 1])}. Busy corridors and thin areas show at a glance.` },
    { short: 'Spot the frequent routes and the sparse ones on one map.', long: `Every colour is a band of frequency, from ${headwayEvery(PUBLIC_TIER_MAXES[0])} up to less often than ${headwayEvery(PUBLIC_TIER_MAXES[PUBLIC_TIER_MAXES.length - 1])}. Compare areas without reading a single schedule.` },
    { short: 'Read a city’s route frequency straight off the map.', long: `Routes are coloured from ${headwayEvery(PUBLIC_TIER_MAXES[0])} to less often than ${headwayEvery(PUBLIC_TIER_MAXES[PUBLIC_TIER_MAXES.length - 1])}. Strong and weak parts of the network are easy to tell apart.` },
  ],
  dayTimeMaps: [
    { short: 'Change the map to a different day and time.', long: `Choose from ${joinList(DAY_TYPES.map(dayInSentence))}. Then pick a window such as the ${PERIOD_WORD.amPeak} or ${PERIOD_WORD.overnight}, and routes recolour to match.` },
    { short: 'Check how service changes through the day and week.', long: `Pick a day type, then a time of day. A route that is frequent ${PERIOD_IN_SENTENCE.amPeak} may run far less often ${PERIOD_IN_SENTENCE.overnight}, and the map shows it.` },
    { short: 'Map the same network on a weekday, a weekend or overnight.', long: `Days on offer are ${joinList(DAY_TYPES.map(dayInSentence))}. Each time of day, from the ${PERIOD_WORD.amPeak} to ${PERIOD_WORD.overnight}, gets its own view.` },
  ],
  frequencyFilter: [
    { short: 'Show only the routes that meet your frequency standard.', long: 'Everything less frequent drops off the map, so the gaps in the frequent network stand out.' },
    { short: 'Hide every route below a frequency you set.', long: 'Routes that run less often than your limit leave the map. What remains is the frequent network, and the breaks in it.' },
    { short: 'Choose a frequency level and keep only routes at or above it.', long: 'Everything below that level is removed, so the places where frequent routes fail to connect are easy to spot.' },
  ],
  compare: [
    { short: 'Put two maps side by side.', long: `Each side takes its own city, day and time of day, such as the same network ${PERIOD_IN_SENTENCE.amPeak} and ${PERIOD_IN_SENTENCE.overnight}.` },
    { short: 'Compare two views of service on one screen.', long: 'Set a city, a day and a time of day for each view. Then check how one place changes between morning and night, or how two cities differ.' },
    { short: 'Check one view of service against another.', long: 'Each view has its own city, day and time of day. Use it to see what changes when only one of the three does.' },
  ],
  routeCard: [
    { short: 'Open any route to see its service hour by hour.', long: 'Where a route splits, each branch gets its own row and colour, so a frequent shared stretch doesn’t hide a thin branch.' },
    { short: 'See a route’s service hour by hour in one chart.', long: 'Each branch of a split route is charted on its own row, in its own colour. That keeps a thin branch visible beside the frequent stretch it shares.' },
    { short: 'Chart one route’s service across the hours of the day.', long: 'Branches are separated, so you can compare each one with the shared trunk. A thin branch doesn’t disappear into the frequent part.' },
  ],
  stopCard: [
    { short: 'See every route at a stop and how often each runs there.', long: 'Frequencies are for that stop at the day and time you picked, which can differ from the route’s overall figure.' },
    { short: 'Check which routes serve a stop and how often each one comes.', long: 'A route can run more or less often at one stop than across its whole length, so the card shows the stop’s own figure for your chosen day and time.' },
    { short: 'Look up a single stop and see how often each route runs there.', long: 'Each figure is for the day and time you picked. Compare it with the route’s overall figure to see where a stop differs.' },
  ],
  agencyPages: [
    { short: 'See an agency’s whole network, or every agency in an area.', long: 'Each agency page lists its routes and how often they run. Area pages bring together the agencies in a metro area.' },
    { short: 'Look at one agency’s full set of routes, or at the agencies in a metro area.', long: 'On an agency page, each route is listed with how often it runs. Area pages let you move from one agency to the next in the same metro area.' },
    { short: 'Start from an agency or a metro area instead of the map.', long: 'Agency pages list every route the agency runs that Atlas has, with how often each one runs. Area pages group the agencies in a metro area.' },
  ],
  mapExport: [
    { short: 'Share a view, or save the map with its source and date.', long: 'A shared link opens the same view on the latest schedules, and a saved image is ready to drop into a report.' },
    { short: 'Send a colleague the exact map you’re looking at.', long: 'A shared link reopens your city, day and time of day on the latest schedules. A saved image keeps the source and date printed on it.' },
    { short: 'Save the map as an image that names its source and date.', long: 'Use it in a report or slide without adding a credit line. To share the live view instead, send a link that opens the same map on the latest schedules.' },
  ],
  settings: [
    { short: 'Choose what the map shows and keep it that way next time.', long: 'Leave the map key in view, and show or hide groups of routes such as part-time routes.' },
    { short: 'Hide the routes you don’t need and keep the map key in view.', long: 'Your choices are saved, so the map looks the same when you come back. Part-time routes are one group you can hide.' },
    { short: 'Tailor the map to the routes you study, and it remembers.', long: 'Show or hide groups of routes, such as part-time routes. You can also keep the map key on screen.' },
  ],
  betaMapItems: [
    { short: 'Try on-demand zones and other new map layers in beta.', long: 'On-demand service shows as the zone it covers, and a route’s sections can be coloured by how often each is served.' },
    { short: 'Preview on-demand zones and other new map layers.', long: 'Each on-demand zone is drawn as the area it covers. A route can also be split into sections, coloured by how often each one is served.' },
    { short: 'Test early map layers, starting with on-demand zones.', long: 'These layers are still in beta. They draw on-demand service as an area and colour parts of a route by how often each part is served.' },
  ],
  devMapItems: [
    { short: 'Check which routes are close to a stop, and who lives around them.', long: 'A stop’s card lists the routes at other stops nearby and how far each is. The context layer shades the map by population density or median household income.' },
    { short: 'Add context to the map: nearby routes, faded part-time service and population.', long: 'Routes that run for only part of a time of day are drawn faded, so they don’t look like service through the whole period. A stop’s card shows routes at close stops, and the context layer shades the map by population density or median household income.' },
    { short: 'See what else is near a stop, and who lives there.', long: 'A stop’s card lists the routes at other close stops, with how far each is. Shade the map by population density or median household income to compare service with where people live.' },
  ],
  history: [
    { short: 'Look back at how a network was scheduled in earlier years.', long: `Agencies appear only when Atlas holds at least ${MIN_HISTORY_DISTINCT_YEARS} years of their schedules. Pick a route to see how its frequency changed over time.` },
    { short: 'See how a route’s frequency has changed over the years.', long: `Choose an agency with at least ${MIN_HISTORY_DISTINCT_YEARS} years of schedules, then open a route. Its chart shows frequency for each year.` },
    { short: 'Compare past years of scheduled service on the map.', long: `Only agencies with at least ${MIN_HISTORY_DISTINCT_YEARS} years of schedules are included, so coverage is partial. Open a route to chart its frequency year by year.` },
  ],
  liveMap: [
    { short: 'Watch vehicles move on the map as they run.', long: 'Each dot is a position reported by the agency’s own live feed. A vehicle’s card names the stop it last passed and the stop it heads to next.' },
    { short: 'Check live vehicle positions on agencies that publish them.', long: 'Positions come straight from the agency’s own live feed. Click a vehicle to see its last stop and its next stop.' },
    { short: 'Follow vehicles along their routes as they run.', long: 'Where an agency shares live positions, the map shows each vehicle. The agency’s own feed supplies the position, the last stop passed and the next stop.' },
  ],
  bunching: [
    { short: 'Find the stops and hours where vehicles pile up and leave long gaps.', long: 'When two vehicles travel together, the stretch behind them goes without service. This is shown for routes with live recordings.' },
    { short: 'Spot where vehicles travel in pairs and where service goes missing.', long: 'A pair of vehicles leaves a long wait for the next one. For routes with live recordings, see which stops and hours it happens at most.' },
    { short: 'See where uneven spacing between vehicles is worst.', long: 'Vehicles that run close together leave long gaps behind them. Routes with live recordings show the stops and hours where it happens most.' },
  ],
  lateness: [
    { short: 'Check how many trips ran late this week compared with last.', long: `Where routes have live recordings, the report shows the hours with the most late trips. It also shows the stops where trips most often fall behind. A late trip is more than ${LATE_ABOVE_MIN} min behind schedule.` },
    { short: 'Find the hours and stops where trips run late.', long: `Reports cover routes with live recordings and are weekly. Each one sets this week’s late trips next to last week’s. A trip counts as late once it’s more than ${LATE_ABOVE_MIN} min behind schedule.` },
    { short: 'Track late trips week by week.', long: `On routes with live recordings, see whether lateness rose or fell since last week. Then see which hours and stops account for the most late trips, with late meaning more than ${LATE_ABOVE_MIN} min behind schedule.` },
  ],
  fleet: [
    { short: 'See how many vehicles a route needs to run more often.', long: 'Pick a route and a time of day. You get the vehicles it uses now and the number needed at each higher level of frequency. Routes that share vehicles are counted as one.' },
    { short: 'Estimate the vehicles needed to add trips on a route.', long: 'Choose a route and a time of day to compare its current vehicle count with each next level of frequency. Where routes share vehicles, they are added up together.' },
    { short: 'Work out the vehicle cost of running a route more often.', long: 'Start with a route and a time of day. Atlas shows the vehicles in use today, then the count for each step up. Routes that share vehicles are totalled together, not one by one.' },
  ],
  schedules: [
    { short: 'Compare two schedules and see which routes changed.', long: 'Each route shows its before and after for frequency, trip count, first and last trip and trip time. The routes that changed most are at the top.' },
    { short: 'Check a proposed schedule against the current one.', long: 'The comparison runs route by route. It shows how often each route runs, how many trips it has, when its first and last trips leave and how long trips take.' },
    { short: 'Find the routes a new schedule changes most.', long: 'Set two schedules side by side and the routes with the biggest changes come first. For each one, see the difference in frequency, trip count, first and last trip and trip time.' },
  ],
  slowest: [
    { short: 'Find where a route slows down.', long: 'Speeds are measured stretch by stretch and hour by hour, from the vehicle trips recorded live.' },
    { short: 'See which parts of a route are slow, and at what hours.', long: 'A route is split into short stretches, and each one is timed hour by hour. Only routes with live recordings can be shown.' },
    { short: 'Spot the slow stretches on a route.', long: 'Speeds come from the vehicle trips recorded live, so you can see where and when a route loses time.' },
  ],
  status: [
    { short: 'See what Atlas has for each agency.', long: 'One table lists every agency with its History years, whether Live records it and whether the AI tools answer for it.' },
    { short: 'Check what Atlas covers for each agency.', long: 'One table shows, for each agency, how many years of History it has, whether Live records it and whether the AI tools can answer for it.' },
    { short: 'See where Atlas has gaps in coverage.', long: 'Coverage is partial, so the table lists each agency and marks what it has: History years, Live recordings and AI tool answers.' },
  ],
  mcp: [
    { short: 'Ask an AI tool how often a route runs.', long: 'It reads the same published schedules as the map. Each answer gives the figure with its hours and source.' },
    { short: 'Get frequency answers inside the AI tool you already use.', long: 'Ask about a route and the answer comes from the schedules behind the map. Every figure comes with the hours it covers and where it came from.' },
    { short: 'Put your schedule questions to an AI tool, not just the map.', long: 'Answers use the same published schedules as the map. You see each figure with its hours and source, so you can check it.' },
  ],
  stories: [
    { short: 'Read research on how service compares between cities.', long: 'Each story asks one question of the data and answers it with dated figures and their sources.' },
    { short: 'Read our research on how service compares between cities.', long: 'Stories on night and frequent service are coming. Each one shows its figures with dates and sources.' },
    { short: 'Check the figures behind our research on city service.', long: 'Every figure in a story carries its date and source, so you can trace it and cite it in your own work.' },
  ],
  support: [
    { short: 'Find help, read what’s changed and contact the team.', long: `The ${PAGE_NAMES.docs} explain how each figure is worked out. ${PAGE_NAMES.whatsNew} lists every change, and you can report a problem from the map.` },
    { short: 'Learn how the figures work, or tell us what’s wrong.', long: `Read the ${PAGE_NAMES.docs} to see how each figure is worked out. To flag an error, report a problem from the map, or request a demo from each product page.` },
    { short: 'Check the docs, follow changes and get in touch.', long: `${PAGE_NAMES.whatsNew} lists every change, so you can see what moved since your last visit. The ${PAGE_NAMES.docs} cover how figures are worked out, and each product page has a demo request.` },
  ],
};

/** CIV-5391: the job-line sets not picked, for each audience page, in page order. */
export const JOB_OTHER_VERSIONS: Partial<Record<FeaturePage, readonly (readonly string[])[]>> = {
  planners: [
    ['Find the routes that miss your service standard', 'Review what changed in the latest schedule', 'Plan the vehicles a frequency increase needs', 'Find the stretches that slow a route down most', 'Check how a route ran this week against last', 'Get a route’s frequency in a chat, without opening the map'],
    ['Show the routes below your frequency standard', 'Compare two schedules and see the biggest changes first', 'Count the vehicles a route needs to run more often', 'Find the stretches where a route is slowest', 'Compare this week’s late trips with last week’s', 'Ask an AI tool for a route’s frequency'],
    ['List the routes that fall short of your standard', 'Check what a new schedule changes', 'Size the fleet for a more frequent route', 'Locate the slowest stretches of a route', 'Set this week’s lateness against last week’s', 'Look up a route’s frequency from an AI chat'],
  ],
  researchers: [
    ['Study how service changed over the years', 'Set a weekday against a Sunday, or one city against another', 'Cite a map with its source and date', 'Pull figures into your analysis with your AI tool'],
    ['Track how a network’s service has changed across past years', 'Compare weekday and Sunday service, or one city with another', 'Cite a map with its source and date attached', 'Bring schedule figures into your analysis through an AI tool'],
    ['Chart how a route’s frequency has changed year by year', 'Contrast weekday and Sunday service, or two cities', 'Credit a map to its source and date in your paper', 'Have your AI tool fetch frequency figures for your analysis'],
  ],
};

// ---- Words shared by the audience and product pages ----

/** The "Where the Data Comes From" section on For Transit Planners, For Researchers and the product pages (CIV-1724). */
export const DATA_SOURCE_TITLE = 'Where the Data Comes From';

/**
 * CIV-5375 (Ryan, 2026-12-12, on the old "Every Monday it checks ... usually shows on the map within a week": "why does it
 * say monday lol", "Feels like we put the fine print in the marketing blurb lol", "'usually shows on the map within a week'
 * sounds unsure too"): what the reader gets, the agencies' own schedules kept current, with no weekday or hedged timing.
 * The checks themselves (weekly for nearly every agency, daily for schedules about to end) are in Docs, Source and
 * Freshness Checks. Counts come from the caller's coverage figures, never typed.
 */
export const dataSourceText = (agencies: string, countries: string) =>
  `Atlas covers ${agencies} transit agencies in ${countries}, read from each agency’s own published schedules. When an agency publishes a new schedule, the map moves to it.`;
