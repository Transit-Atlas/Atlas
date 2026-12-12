import { DAY_TYPES, dayInSentence } from '../dayTypes';
import { PUBLIC_TIER_MAXES } from '../config';
import { headwayEveryList } from '../headwayText';
import { joinList } from '../overflowText';
import { longDate } from '../dateText';
import { FEATURE_NAMES, PAGE_NAMES } from '../pageNames';
import { MCP_APP_NAMING_BAR } from '../mcpTestTally';
import { LATE_ABOVE_MIN } from '../rules/live';
import { PERIOD_LABELS, TIME_PERIODS, type PeriodKey } from '../rules/periods';
import { hourRange } from '../timeText';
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
/** A time of day's clock hours from the map's own settings, e.g. "6–9 AM" (CIV-5017: never typed). */
const periodHours = (key: PeriodKey): string => {
  const p = TIME_PERIODS.find(x => x.key === key)!;
  return hourRange(p.startHour, p.endHour);
};

export const PLANNERS_COPY = {
  intro: 'See how often every route is scheduled to run, at every hour, across every agency in the region. It’s built for agency planners, consultants and city and regional staff.',
  cards: {
    frequency: { title: 'See Frequency, Not Just Routes', text: `Every route is coloured by how often it comes, ${headwayEveryList(PUBLIC_TIER_MAXES)} min, or less often. Pick a frequency and only the routes that meet it stay on the map — so you can check your network against your own standard.` },
    // Ryan: "Probably need to be edited later ngl"; the text is unchanged for now.
    dayTime: { title: 'Service by Day and Time', text: `Switch between ${joinList(DAY_TYPES.map(dayInSentence))}, then pick a time of day from ${PERIOD_LABELS.amPeak} (${periodHours('amPeak')}) to ${PERIOD_LABELS.overnight.toLowerCase()} (${periodHours('overnight')}), so rush hour, midday and late-night service each get their own map. ${FEATURE_NAMES.compare} puts two of them side by side on desktop, and any route opens an hourly chart of how often it comes, from its first trip to its last.` },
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
    history: { title: 'How Service Changed, Year by Year', text: `Past schedules are kept as dated snapshots, at least ${MIN_HISTORY_DISTINCT_YEARS} years for each agency shown, so a study of service growth or cuts can start from what was scheduled. Pick a year to map an agency’s routes as they ran then, and open any route to see its frequency over the years.`, beta: true },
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
/** The example question, asked once on the Ask card and quoted on the Real Answer card. */
const AI_EXAMPLE_QUESTION = 'How often does the 504 run on Sunday mornings?';
/** Atlas's answer on November 28, 2026 (hosted MCP, route_frequency TTC 504, Sunday, 8 AM–12 PM). A dated quote, not a live figure. */
const AI_EXAMPLE_ANSWER = `the first trip leaves at 7:37 AM, and from 9 AM each branch runs every 10 minutes, with a streetcar every 5 minutes on the busiest part of the route, from the schedule valid through ${longDate(AI_EXAMPLE_SCHEDULE_END)}.`;

export const AI_ASSISTANT_COPY = {
  // CIV-4633 (Editorial, 2026-12-08, CIV-4304 rule; Ryan: "but ai sounds like we offer a ai assistant"): the reader's own
  // AI tool, in the words of Ryan's hosted card ("your existing workplace AI solutions"), never "your AI assistant".
  intro: 'Ask the AI tool you already use how often a route runs, and it answers with Atlas’s own figures from the published schedules on the Atlas map, with the hours each answer covers and the date the schedule runs to.',
  cards: {
    ask: { title: 'Ask in Your Own Words', text: `Ask the way you’d ask a colleague, such as “${AI_EXAMPLE_QUESTION}” The answer gives the figures and says where they come from.` },
    // Atlas's answer on November 28, 2026 (hosted MCP, route_frequency TTC 504, Sunday, 8 AM–12 PM). A dated quote, not a live figure.
    example: { title: 'A Real Answer', text: `Asked “${AI_EXAMPLE_QUESTION}”, the answer said that ${AI_EXAMPLE_ANSWER}` },
    // CIV-5225 (Editorial, 2026-12-12, CIV-4304 rule; Ryan on "Where Atlas has the data" and "Where Atlas records live
    // positions": "this is bad editorial"): the limits name the agencies each product covers, not a place Atlas is.
    covers: { title: 'What You Can Ask', text: `How often each route runs at each time of day, and the routes near a corner or station. For some agencies, the answers also give the vehicles a route needs. For the agencies ${FEATURE_NAMES.history} covers, they show how a route has changed over the years, and for the agencies ${PAGE_NAMES.liveProduct} covers, where vehicles are running close together or far apart right now.` },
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
  /** CIV-4543: the real answer alone, for the product page's Ask card, which already asks the question. */
  exampleAnswer: `The answer said that ${AI_EXAMPLE_ANSWER}`,
  access: 'The tool is open by invitation while we test it. Ask for a link and we’ll set it up with you.',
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
      { title: ask.title, text: `${ask.text} ${AI_ASSISTANT_COPY.exampleAnswer}` },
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
    now: { title: 'Where Vehicles Are Right Now', text: 'The map shows each vehicle from the agency’s own live data, with the stop it just passed and the next one. Open a route to see how far apart its vehicles are.' },
    gaps: { title: 'Bunching and Long Gaps', text: 'Live shows where two vehicles run together and where a long gap opens behind them. People wait longest in those gaps, so that is where service feels worst.' },
    week: { title: 'How a Route Did This Week', text: `Each route’s page shows how many trips ran late this week against last week, and at which hours. Late means more than ${LATE_ABOVE_MIN} minutes behind schedule.` },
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
    fleet: { title: PAGE_NAMES.studioVehicles, text: 'Pick a route and a time of day to see how many vehicles it runs now, and how many it would need to run more often. Routes that share vehicles are counted together.' },
    schedules: { title: PAGE_NAMES.studioSchedules, text: PLANNERS_COPY.cards.beforeAfter.text },
    slowest: { title: 'Slowest Stretches', text: `See where a route’s vehicles slow down, stretch by stretch and by time of day, from the trips ${PAGE_NAMES.liveProduct} has recorded.` },
    // CIV-4633: the same card as the AI page's, so the same title.
    ai: { title: AI_ASSISTANT_COPY.cards.hosted.title, text: AI_ASSISTANT_COPY.cards.hosted.text, emphasis: AI_ASSISTANT_COPY.cards.hosted.emphasis },
  } satisfies Record<string, FeatureCardCopy>,
  demo: 'We’ll walk through your agency’s schedules with you and show how many vehicles each route needs and where they lose time.',
};
