/**
 * CIV-5327 (Ryan: "I wonder if we should come up with a temporary page of features then from there we can basically decide
 * where/how they appear", "I feel like this is getting very chaotic and disorganized"): every Atlas feature once, with its
 * one-line benefit, its one home page and the other pages that give only that line and a link. Strategy's placement plan
 * (2026-12-12, on CIV-5327) sets `home` and `also`; `today` is where page copy describes each feature now (a sweep of main,
 * 2026-12-12). Product pages read their lines from it, so a feature is worded in one place only. CIV-6110: the internal
 * page that also showed this file (and the spare versions only it read) is deleted; the spare wording moved out of this repo.
 *
 * Ryan (2026-12-12, pick 1): "have a sinlge page where we have for example the title for each feature then can have either
 * one (or even multiple different ways) we speak/describe each feature". `short` and `long` are Editorial's (CIV-5325),
 * null until written; FEATURE_WAYS (below) holds every wording the pages show today, which pages read from here.
 */
import { DAY_TYPES, dayInSentence, type DayType } from './dayTypes';
import { PERIOD_WORD } from './periodWords';
import { PERIOD_LABELS, TIME_PERIODS, type PeriodKey } from './rules/periods';
import { hourRange } from './timeText';
import { joinList } from './overflowText';
import { longDate } from './dateText';
import { FEATURE_NAMES } from './pageNames';
import { LATE_ABOVE_MIN } from './rules/live';
import { MIN_HISTORY_DISTINCT_YEARS } from './historyEligibility';
import { PAGE_NAMES, PRODUCT_NAMES } from './pageNames';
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
  { key: 'mcp', name: PRODUCT_NAMES.mcp, short: 'Ask your AI tool how often a route is scheduled to run.', long: 'Answers use the same published schedules as the map. You see each figure with its hours and source, so you can check it.', state: 'dev', today: ['mcp', 'about', 'studio', 'footer'], home: 'mcp', also: ['about', 'studio', 'researchers'], note: 'Studio’s AI card becomes a one-line link here.' },
  { key: 'stories', name: 'Research stories (Night, Frequent Service, drafts)', short: 'Read short studies of transit service, one question at a time.', long: 'Each study begins with one question, such as how much service is scheduled overnight. The answer comes with dated figures and the source of each, ready to check against your own agency.', state: 'draft', today: ['about', 'footer'], home: null, homeNote: 'Research, once published.', also: [] },
  { key: 'support', name: 'Docs, What’s New, Report a problem, Request a demo', short: 'Get help, see what’s new and reach us.', long: `The ${PAGE_NAMES.docs} explain how each figure is worked out, and ${PAGE_NAMES.whatsNew} lists what’s changed. You can report a problem from the map, and request a demo from each product page.`, state: 'public', today: ['docs', 'whatsNew', 'footer', 'planners', 'researchers', 'live', 'studio', 'mcp'], home: null, homeNote: 'Their own places.', also: [] },
];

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
    // CIV-5811 (Ryan, on "the way you'd ask a colleague": "not the way you'd ask a colleague because the MCP is smarter"):
    // no comparison with a person.
    mcpAsk: { title: 'Ask in Your Own Words', text: 'Ask the AI tool you already use. The answer gives the figures with the hours they cover and where they come from.' },
    // Atlas's answer on November 28, 2026 (hosted MCP, route_frequency TTC 504, AI_EXAMPLE_WINDOW below). A dated quote, not a live figure.
    // CIV-5712 (Ryan: "If we want to say that, then we should show it"): the answer itself, shown with its question.
    mcpExample: { title: 'A Real Answer', text: AI_EXAMPLE_ANSWER, exchange: AI_EXAMPLE_EXCHANGE },
    // CIV-5225 (Editorial, 2026-12-12, CIV-4304 rule; Ryan on "Where Atlas has the data" and "Where Atlas records live
    // positions": "this is bad editorial"): the limits name the agencies each product covers, not a place Atlas is.
    mcpCovers: { title: 'What You Can Ask', text: `How often each route runs at each time of day, and the routes near a corner or station. For some agencies, the answers also give the vehicles a route needs. For the agencies ${FEATURE_NAMES.history} covers, they show how a route has changed over the years, and for the agencies ${PAGE_NAMES.liveProduct} covers, where vehicles are running close together or far apart right now.` },
    // CIV-4287: Ryan wrote this card's text and approved it word for word on 2026-12-07, with "existing" in italics; the title
    // is Editorial's, with no install or download angle (CIV-4406).
    mcpHosted: MCP_HOSTED,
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
  ],
} as const satisfies Partial<Record<FeaturePage, readonly PageCard[]>>;

/** A page's card size: full cards, or Mini cards showing a crop of the picture or none (CIV-5116, Ryan's pick). */
export type PageCardSize = { size: 'full' } | { size: 'mini'; picture: 'crop' | 'none' };

/** Each page's card size (CIV-5116). CIV-5752 (Ryan picked 1: full-size cards on About, after "i did ask repeatedly what these
 *  would look like as full cards on the homepage"): About's product cards are Full, with their product picture. */
export const PAGE_CARD_SIZE = {
  about: { size: 'full' },
  planners: { size: 'full' },
  researchers: { size: 'full' },
  live: { size: 'full' },
  studio: { size: 'full' },
  mcp: { size: 'full' },
} as const satisfies Record<keyof typeof PAGE_CARDS, PageCardSize>;

/** A card's words. */
export const cardWords = (card: PageCard): FeatureCardCopy & { link?: string } =>
  (FEATURE_WAYS[card.feature] as Record<string, FeatureCardCopy & { link?: string }>)[card.way];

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
