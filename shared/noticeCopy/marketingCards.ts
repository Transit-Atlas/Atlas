import { DAY_TYPES, dayInSentence } from '../dayTypes';
import { PUBLIC_TIER_MAXES } from '../config';
import { headwayEveryList } from '../headwayText';
import { joinList } from '../overflowText';
import { longDate } from '../dateText';
import { FEATURE_NAMES, PAGE_NAMES } from '../pageNames';
import { MCP_APP_NAMING_BAR } from '../mcpTestTally';
import { LATE_ABOVE_MIN } from '../rules/live';

/**
 * Every marketing-style card's words, in one file (CIV-4304, Ryan 2026-12-06: "should we centralize the wording we use in
 * all these marketing style cards essentially to avoid this shit"): the About, For Transit Planners, For Researchers and
 * AI assistant pages. A page or feature name comes from shared/pageNames.ts, never typed here; marketingCardWords.test.ts
 * reads this file and fails on a typed name or on setup and planning jargon.
 */

/** About's Where / When / How often cards (CIV-1206 D), moved here from AboutPage.tsx unchanged. */
export const ABOUT_QUESTIONS = [
  { title: 'Where', body: 'See the routes and places connected by a network.' },
  { title: 'When', body: 'See what still runs in the morning, evening or overnight.' },
  { title: 'How often', body: 'Compare scheduled frequency without opening a schedule.' },
] as const;

/** About's research section heading, moved here from AboutPage.tsx unchanged ("Explore Our Research"). */
export const ABOUT_RESEARCH_HEADING = `Explore Our ${PAGE_NAMES.research}`;

// ---- For Transit Planners and For Researchers pages (CIV-1793): Ryan's words, 2026-11-16, word for word ----
/** One feature card's words: a title of about five words (title case) and two sentences that never name Atlas. */
export type FeatureCardCopy = { title: string; text: string; /** Shows the Beta tag beside the title. */ beta?: boolean; /** A word in `text` shown in italics, as Ryan wrote it. */ emphasis?: string };

/** The About page's headline (CIV-1206 D), a sentence, so it stays sentence case. */
export const ABOUT_HEADLINE = 'Find the transit service that’s scheduled to run.';

/** What Atlas is, in one line: the About page's hero. Its home is shared/pageNames, so the search descriptions use it too. */
export { ATLAS_MAP_SUMMARY } from '../pageNames';

/** The About page's closing section heading, above ATLAS_INTRO_TEXT (CIV-1733). */
export const ABOUT_CLOSER_HEADING = 'Built for looking closer.';

/** The "Where the Data Comes From" section on the For Transit Planners and For Researchers pages (CIV-1724). */
export const DATA_SOURCE_TITLE = 'Where the Data Comes From';

export const dataSourceText = (agencies: string, countries: string) =>
  `Atlas covers ${agencies} transit agencies in ${countries}. It reads each agency’s published schedule data and checks most agencies for updates every week, so a service change shows up soon after the agency publishes it. If an agency’s schedule has run out, Atlas says so on the map.`;

/** For Transit Planners: the hero's line (CIV-1788), the seven cards in a planner's workflow order (CIV-1710) and the demo card. */
export const PLANNERS_COPY = {
  intro: 'See how often every route runs, at every hour, across every agency in the region. It’s built for agency planners, consultants and city and regional staff.',
  cards: {
    frequency: { title: 'See Frequency, Not Just Routes', text: `Every route is coloured by how often it comes, ${headwayEveryList(PUBLIC_TIER_MAXES)} min, or less often. Pick a frequency and only the routes that meet it stay on the map — so you can check your network against your own standard.` },
    // Ryan: "Probably need to be edited later ngl"; the text is unchanged for now.
    dayTime: { title: 'Service by Day and Time', text: `Switch between ${joinList(DAY_TYPES.map(dayInSentence))}, then pick a time of day from AM peak to overnight, so peak, off-peak and owl service each get their own map. ${FEATURE_NAMES.compare} puts two of them side by side on desktop, and any route opens an hourly chart of how often it comes, from its first trip to its last.` },
    agencies: { title: 'Every Agency on One Map', text: 'Transit doesn’t stop at an agency’s border, and neither does the map. See every agency’s routes together, or filter to just one.' },
    beforeAfter: { title: 'Before and After a Schedule Change', text: 'Compare two versions of a schedule route by route, for frequency, trips, first and last trips and trip time. Routes are grouped by how much they changed.', beta: true },
    vehiclesNeeded: { title: 'Vehicles Needed at Every Frequency', text: 'Pick a route and a time of day to see how many vehicles it runs now, and how many it would need for more frequent service. Routes that share vehicles are counted together.', beta: true },
    delays: { title: 'Where Delays Build Up', text: 'Every TTC streetcar’s position is recorded each minute and checked against the schedule. Each route’s page shows where delays start, which stops run late most often and how this week compares with last.', beta: true },
    share: { title: 'Share What You Find', text: 'Send a link that opens the same place and settings, with the latest schedules. Or export a map image with a dated source line, ready for a slide deck or a report.' },
  } satisfies Record<string, FeatureCardCopy>,
  demo: 'We’ll explore your network with you and show how the map can back up your next service review.',
};

/** For Researchers: the three cards (History is beta only) and the demo card. Its hero line is ATLAS_INTRO_TEXT. */
export const RESEARCHERS_COPY = {
  cards: {
    history: { title: 'How Service Changed, Year by Year', text: 'Past schedules are kept as dated snapshots, so a study of service growth or cuts can start from what was actually scheduled. Pick a year to map an agency’s routes as they were scheduled then, and open any route to see its frequency over the years.', beta: true },
    compareCities: { title: 'Compare Cities on One Map', text: 'Put two maps side by side, each with its own city, day, time of day and frequency. Set one network’s weekday against its Sunday, or one city’s rush hour against another’s.' },
    cite: { title: 'Maps You Can Cite', text: 'Every exported map has a source and a date on it, so it’s ready to cite. A link opens the same view with the latest schedules.' },
  } satisfies Record<string, FeatureCardCopy>,
  demo: 'We’ll explore your research question with you and show how the map can back up your next study.',
};

/**
 * Atlas Studio for AI assistants (CIV-3254): the feature page and its About card. Every word is proposed, waiting on
 * Ryan's word-for-word OK (Strategy's contents list: examples, coverage, exclusions, hosted only, the privacy line,
 * never overstated). Counts come from their shared sources: `agencies` from coverageAgenciesText, `excluded` from
 * the MCP settings (redistributionExcludedSlugs).
 */
/** The schedule end date Atlas's answer quoted in the AI assistant page's example (TTC, November 28, 2026). */
const AI_EXAMPLE_SCHEDULE_END = '20261221';

export const AI_ASSISTANT_COPY = {
  intro: 'Ask your AI assistant how often a route runs, and it answers with Atlas’s own figures from the published schedules on the Atlas map, with the hours each answer covers and the date the schedule runs to.',
  cards: {
    ask: { title: 'Ask in Your Own Words', text: 'Ask the way you’d ask a colleague, such as “How often does the 504 run on Sunday mornings?” The answer gives the figures and says where they come from.' },
    // Atlas's answer on November 28, 2026 (hosted MCP, route_frequency TTC 504, Sunday, 8 AM–12 PM). A dated quote, not a live figure.
    example: { title: 'An Example Answer', text: `Asked “How often does the 504 run on Sunday mornings?”, it answered that the first trip leaves at 7:37 AM, and from 9 AM each branch runs every 10 minutes, with a streetcar every 5 minutes on the busiest part of the route, from the schedule valid through ${longDate(AI_EXAMPLE_SCHEDULE_END)}.` },
    covers: { title: 'What You Can Ask', text: 'How often each route runs at each time of day and the routes near a corner or station. Where Atlas has the data, the answers cover how a route has changed over the years and the vehicles it needs. Where Atlas records live positions, they also say where vehicles are running close together or far apart right now.' },
    // CIV-4287: Ryan wrote this card's text and approved it word for word on 2026-12-07, with "existing" in italics; the title
    // is Editorial's, with no install or download angle (CIV-4406).
    hosted: { title: 'Works with Your AI Tools', text: 'Add Atlas to your existing workplace AI solutions and better understand your data in minutes.', emphasis: 'existing' },
    privacy: { title: 'Your Questions', text: 'Atlas keeps the questions asked through the tool, and deletes yours if you ask.' },
  } satisfies Record<string, FeatureCardCopy>,
  coverage: (agencies: string, excluded: string): FeatureCardCopy => ({ title: 'Every Agency on the Map, With a Few Exceptions', text: `Answers cover the ${agencies} agencies on the Atlas map, except ${excluded} whose data terms don’t allow Atlas to pass their data on to other tools.` }),
  /**
   * CIV-4220 (Ryan, 2026-12-05: "should we list what AIs it works with based on what we have tested"): the AI apps it has
   * been tested with, each with its questions asked, read from the CIV-4221 tally (MCP_TEST_TALLY), never typed here.
   * Proposed wording, waiting on Ryan's OK. CIV-4287: shown only once an app qualifies; the last sentence states that bar.
   */
  tested: (apps: readonly { app: string; questions: string }[]): FeatureCardCopy => ({
    title: 'Tested in These AI Apps',
    text: `So far we’ve asked the tool real questions in ${joinList(apps.map(a => `${a.app} (${a.questions})`))}. We list an AI app here once it gets at least ${Math.round(MCP_APP_NAMING_BAR.rightShare * 10)} in 10 right across ${MCP_APP_NAMING_BAR.questions} different questions.`,
  }),
  access: 'The tool is open by invitation while we test it. Ask for a link and we’ll set it up with you.',
  /** The About page's card, on the same switch as the page (FEATURES.aiAssistant). */
  // CIV-4287, Ryan 2026-12-05 on this card: "only claude/" (the help pages cover every AI app). Not asked for: the new words.
  aboutCard: { title: 'Ask Atlas From Your AI Assistant', text: 'Ask your AI assistant how often a route runs and get Atlas’s own figures, from the same published schedules as the map.', link: 'See how it works' },
};

/**
 * CIV-4301: Live's product page. Ryan approved every line word for word on 2026-12-06 ("the rest as written"; the opening
 * replaces the colon version: "I don't like : for the most part"). The late limit is the shared number (LATE_ABOVE_MIN),
 * written the way he approved it ("5.5 minutes"), never retyped.
 */
export const LIVE_PRODUCT_COPY = {
  intro: `${PAGE_NAMES.liveProduct} shows where vehicles are right now, and where service runs late or bunches up.`,
  cards: {
    now: { title: 'Where Vehicles Are Right Now', text: 'The map shows each vehicle from the agency’s own live data, with the stop it just passed and the next one. Open a route to see how far apart its vehicles are.' },
    gaps: { title: 'Bunching and Long Gaps', text: 'Live shows where two vehicles run together and where a long gap opens behind them. People wait longest in those gaps, so that is where service feels worst.' },
    week: { title: 'How a Route Did This Week', text: `Each route’s page shows how many trips ran late this week against last week, and at which hours. Late means more than ${LATE_ABOVE_MIN} minutes behind schedule.` },
  } satisfies Record<string, FeatureCardCopy>,
  demo: 'We’ll walk through your agency’s live service with you and show where people wait longest.',
};

/**
 * CIV-4301: Studio's product page, in the words Editorial decided on CIV-4304 (comments 8f3e27a0 and 1f217b9c): the
 * opening "built on the same data as the map", the tool named Fleet, and "Slowest Stretches". Cards already worded
 * elsewhere are reused, never retyped: Schedules is the For Transit Planners comparison card's text, and Ask Your AI
 * Assistant is the AI page's card Ryan wrote (CIV-4287, "existing" in italics). The demo line is new, for Editorial.
 */
export const STUDIO_PRODUCT_COPY = {
  intro: `${PAGE_NAMES.studioProduct} is a set of tools for one agency at a time, built on the same data as the map.`,
  cards: {
    fleet: { title: PAGE_NAMES.studioVehicles, text: 'Pick a route and a time of day to see how many vehicles it runs now, and how many it would need to run more often. Routes that share vehicles are counted together.' },
    schedules: { title: PAGE_NAMES.studioSchedules, text: PLANNERS_COPY.cards.beforeAfter.text },
    slowest: { title: 'Slowest Stretches', text: 'See where a route’s vehicles slow down, stretch by stretch and by time of day, from their recorded trips.' },
    ai: { title: 'Ask Your AI Assistant', text: AI_ASSISTANT_COPY.cards.hosted.text, emphasis: AI_ASSISTANT_COPY.cards.hosted.emphasis },
  } satisfies Record<string, FeatureCardCopy>,
  demo: 'We’ll walk through your agency’s schedules with you and show how many vehicles each route needs and where they lose time.',
};
