import { DAY_TYPES, dayInSentence } from '../dayTypes';
import { PUBLIC_TIER_MAXES } from '../config';
import { headwayEveryList } from '../headwayText';
import { joinList } from '../overflowText';
import { FEATURE_NAMES, PAGE_NAMES } from '../pageNames';
import { MCP_APP_NAMING_BAR } from '../mcpTestTally';
import { LATE_ABOVE_MIN } from '../rules/live';
import { PERIOD_LABELS } from '../rules/periods';
import { MIN_HISTORY_DISTINCT_YEARS } from '../historyEligibility';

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

/** The About page's headline (CIV-1206 D), a sentence, so it stays sentence case. CIV-4684 question A (accuracy first, AGENTS.md,
 *  Ryan 2026-12-09): Atlas maps schedules, so it no longer says "actually runs". */
export const ABOUT_HEADLINE = 'Find out how often transit is scheduled to run.';

/** What Atlas is, in one line: the About page's hero. Its home is shared/pageNames, so the search descriptions use it too. */
export { ATLAS_MAP_SUMMARY } from '../pageNames';

/** The About page's closing section heading, above ATLAS_INTRO_TEXT (CIV-1733). */
export const ABOUT_CLOSER_HEADING = 'Built for looking closer.';

/** The "Where the Data Comes From" section on the For Transit Planners and For Researchers pages (CIV-1724). */
export const DATA_SOURCE_TITLE = 'Where the Data Comes From';

export const dataSourceText = (agencies: string, countries: string) =>
  // CIV-5008 (reader panel, 2026-12-10: every page's readers doubted "checks most agencies ... soon after"): the feed
  // check runs every Monday (refresh-feeds.yml) and covers 667 of the 670 public agencies (3 are updated by hand), so the
  // line says when and how long. Settled by Editorial under CIV-4304 (CIV-4287: none of Ryan's words), 2026-12-12.
  `Atlas covers ${agencies} transit agencies in ${countries}. Every Monday it checks almost every agency’s published schedule for a new one, so a service change usually shows on the map within a week of the agency publishing it. If an agency’s schedule has run out, Atlas says so on the map.`;

/** For Transit Planners: the hero's line (CIV-1788), the seven cards in a planner's workflow order (CIV-1710) and the demo card. */
export const PLANNERS_COPY = {
  intro: 'See how often every route is scheduled to run, at every hour, across every agency in the region. It’s built for agency planners, consultants and city and regional staff.',
  cards: {
    frequency: { title: 'See Frequency, Not Just Routes', text: `Every route is coloured by how often it comes, ${headwayEveryList(PUBLIC_TIER_MAXES)} min or less often. Pick a frequency to check your network against your own standard.` },
    // Ryan: "Probably need to be edited later ngl"; CIV-5325 (Editorial, 2026-12-12) shortened it.
    dayTime: { title: 'Service by Day and Time', text: `See ${joinList(DAY_TYPES.map(dayInSentence))} service, from ${PERIOD_LABELS.amPeak} to ${PERIOD_LABELS.overnight.toLowerCase()}, each on its own map. Any route opens an hour-by-hour chart of how often it comes.` },
    agencies: { title: 'Every Agency on One Map', text: 'Transit doesn’t stop at an agency’s border, and neither does the map. See every agency’s routes together, or filter to just one.' },
    beforeAfter: { title: 'Before and After a Schedule Change', text: 'See what a schedule change does to each route. The biggest changes come first.', beta: true },
    vehiclesNeeded: { title: 'Vehicles Needed at Every Frequency', text: 'Find out how many more vehicles more frequent service would take. Routes that share vehicles are counted together.', beta: true },
    delays: { title: 'Where Delays Build Up', text: 'See where delays start and which stops run late most often. It’s measured from each vehicle’s recorded position.', beta: true },
    share: { title: 'Share What You Find', text: 'Send a link that opens the same view. Or save the map as an image with its source and date, ready for a report.' },
  } satisfies Record<string, FeatureCardCopy>,
  demo: 'We’ll explore your network with you and show how the map can back up your next service review.',
};

/** For Researchers: the three cards (History is beta only) and the demo card. Its hero line is ATLAS_INTRO_TEXT. */
export const RESEARCHERS_COPY = {
  cards: {
    history: { title: 'How Service Changed, Year by Year', text: `Map an agency’s routes as they were scheduled in past years, with at least ${MIN_HISTORY_DISTINCT_YEARS} years for each agency shown. Open any route to see its frequency over time.`, beta: true },
    compareCities: { title: 'Compare Cities on One Map', text: 'Put two maps side by side, each with its own city, day and time of day. Set one network’s weekday against its Sunday.' },
    cite: { title: 'Maps You Can Cite', text: 'Every saved map carries its source and date, so it’s ready to cite. A link opens the same view.' },
  } satisfies Record<string, FeatureCardCopy>,
  demo: 'We’ll explore your research question with you and show how the map can back up your next study.',
};

/**
 * Atlas Studio for AI assistants (CIV-3254): the feature page and its About card. Every word is proposed, waiting on
 * Ryan's word-for-word OK (Strategy's contents list: examples, coverage, exclusions, hosted only, the privacy line,
 * never overstated). Counts come from their shared sources: `agencies` from coverageAgenciesText, `excluded` from
 * the MCP settings (redistributionExcludedSlugs).
 */
export const AI_ASSISTANT_COPY = {
  // CIV-4633 (Editorial, 2026-12-08, CIV-4304 rule; Ryan: "but ai sounds like we offer a ai assistant"): the reader's own
  // AI tool, in the words of Ryan's hosted card ("your existing workplace AI solutions"), never "your AI assistant".
  intro: 'Connect the AI tool you already use to the same published schedules as the map.',
  cards: {
    // CIV-5325 (Editorial, 2026-12-12; Ryan on the old card: "so fucking bad"): no quoted question, no dated answer.
    ask: { title: 'Ask in Your Own Words', text: 'Ask about a route the way you’d ask a colleague. You get the figures and the hours they cover.' },
    // CIV-5225 (Editorial, 2026-12-12, CIV-4304 rule; Ryan on "Where Atlas has the data" and "Where Atlas records live
    // positions": "this is bad editorial"): the limits name the agencies each product covers, not a place Atlas is.
    covers: { title: 'What You Can Ask', text: `How often each route runs through the day, and which routes stop near a place. For some agencies, also the vehicles a route needs, how it has changed over the years, and where vehicles run close together right now.` },
    // CIV-4287: Ryan wrote this card's text and approved it word for word on 2026-12-07, with "existing" in italics; the title
    // is Editorial's, with no install or download angle (CIV-4406).
    hosted: { title: 'Works with Your AI Tools', text: 'Add Atlas to your existing workplace AI solutions and better understand your data in minutes.', emphasis: 'existing' },
    privacy: { title: 'Your Questions', text: 'Atlas keeps the questions you ask, and deletes yours on request.' },
  } satisfies Record<string, FeatureCardCopy>,
  coverage: (agencies: string, excluded: string): FeatureCardCopy => ({ title: 'Every Agency on the Map, With a Few Exceptions', text: `Answers cover the ${agencies} agencies on the map, except ${excluded} whose data terms don’t allow it.` }),
  /**
   * CIV-4220 (Ryan, 2026-12-05: "should we list what AIs it works with based on what we have tested"): the AI apps it has
   * been tested with, each with its questions asked, read from the CIV-4221 tally (MCP_TEST_TALLY), never typed here.
   * Proposed wording, waiting on Ryan's OK. CIV-4287: shown only once an app qualifies; the last sentence states that bar.
   */
  tested: (apps: readonly { app: string; questions: string }[]): FeatureCardCopy => ({
    title: 'Tested in These AI Apps',
    text: `So far we’ve asked the tool real questions in ${joinList(apps.map(a => `${a.app} (${a.questions})`))}. We list an AI app here once it gets at least ${Math.round(MCP_APP_NAMING_BAR.rightShare * 10)} in 10 right across ${MCP_APP_NAMING_BAR.questions} different questions.`,
  }),
  access: 'The tool is open by invitation while we test it. Ask us for a link.',
  /** The About page's card, on the same switch as the page (FEATURES.aiAssistant). */
  // CIV-4287, Ryan 2026-12-05 on this card: "only claude/" (the help pages cover every AI app). Not asked for: the new words.
  aboutCard: { title: 'Use Atlas in Your Own AI Tools', text: 'Ask the AI tool you already use how often a route runs and get figures from the same published schedules as the map.', link: 'See how it works' },
};

/**
 * CIV-4543: the MCP's product page in Product's plan (comment 5c937023): seven cards down to five, every word from
 * AI_ASSISTANT_COPY. The dated real answer folds into Ask in Your Own Words as its example, without asking the question twice; the coverage line closes What
 * It Can Answer; the tested card shows only once an app qualifies (CIV-4287). No new headings (Editorial).
 */
export const mcpProductCopy = (coverage: FeatureCardCopy, tested: FeatureCardCopy | null) => {
  const { ask, covers, hosted, privacy } = AI_ASSISTANT_COPY.cards;
  return {
    intro: AI_ASSISTANT_COPY.intro,
    cards: [
      ask,
      { title: covers.title, text: `${covers.text} ${coverage.text}` },
      hosted,
      ...(tested ? [tested] : []),
      privacy,
    ] satisfies FeatureCardCopy[],
    demo: AI_ASSISTANT_COPY.access,
  };
};

/**
 * CIV-4301: Live's product page. Ryan approved every line word for word on 2026-12-06 ("the rest as written"; the opening
 * replaces the colon version: "I don't like : for the most part"). The late limit is the shared number (LATE_ABOVE_MIN),
 * written the way he approved it ("5.5 minutes"), never retyped.
 */
/**
 * CIV-5019 (Ryan, 2026-12-10, picked 1: a one-line subheading under each product page's title, after the reader panel's
 * three readers didn't know what "MCP" meant). Editorial wrote the lines under CIV-4304, one form for all three: a short
 * imperative sentence saying what the page lets you do; the MCP line is Ryan's own example.
 */
export const PRODUCT_SUBHEADINGS = {
  live: 'See where transit is running right now.',
  studio: 'Look closer at one agency’s service, route by route.',
  mcp: 'Ask your AI tool about Atlas’s transit data.',
} as const;

export const LIVE_PRODUCT_COPY = {
  intro: `${PAGE_NAMES.liveProduct} shows where vehicles are right now, and where service runs late or bunches up.`,
  cards: {
    now: { title: 'Where Vehicles Are Right Now', text: 'See each vehicle on the map, with the stop it just passed and the next one.' },
    gaps: { title: 'Bunching and Long Gaps', text: 'See where vehicles run close together and where long gaps open up behind them.' },
    week: { title: 'How a Route Did This Week', text: `See how many trips ran late this week compared with last week, hour by hour. Late means more than ${LATE_ABOVE_MIN} minutes behind schedule.` },
  } satisfies Record<string, FeatureCardCopy>,
  // CIV-5015 (Ryan, 2026-12-10, picked 1, word for word): says what the agency provides, the reader panel's main doubt.
  demo: 'We’ll walk through your agency’s live service with you, using the live data your agency already publishes.',
};

/**
 * CIV-4301: Studio's product page, in the words Editorial decided on CIV-4304 (comments 8f3e27a0 and 1f217b9c): the
 * opening "built on the same data as the map", the tool named Fleet, and "Slowest Stretches". Cards already worded
 * elsewhere are reused, never retyped: Schedules is the For Transit Planners comparison card's text, and Works with Your
 * AI Tools is the AI page's card Ryan wrote (CIV-4287, "existing" in italics). The demo line is new, for Editorial.
 */
export const STUDIO_PRODUCT_COPY = {
  intro: `${PAGE_NAMES.studioProduct} is a set of tools for one agency at a time, built on the same data as the map.`,
  cards: {
    fleet: { title: PAGE_NAMES.studioVehicles, text: 'Pick a route and a time of day to see the vehicles it runs now and at each more frequent level.' },
    schedules: { title: PAGE_NAMES.studioSchedules, text: 'Compare two schedules route by route, for frequency, trips, first and last trips and trip time.' },
    slowest: { title: 'Slowest Stretches', text: 'See where a route slows down, stretch by stretch and by time of day.' },
    // CIV-4633: the same card as the AI page's, so the same title.
    ai: { title: AI_ASSISTANT_COPY.cards.hosted.title, text: AI_ASSISTANT_COPY.cards.hosted.text, emphasis: AI_ASSISTANT_COPY.cards.hosted.emphasis },
  } satisfies Record<string, FeatureCardCopy>,
  demo: 'We’ll walk through your agency’s service with you, route by route.',
};
