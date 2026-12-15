import { joinList } from '../overflowText';
import { PAGE_NAMES, PRODUCT_NAMES, ATLAS_MAP_SUMMARY } from '../pageNames';
import { FEATURES } from '../rules/flags';
import { countWord } from '../numberText';
import { MCP_APP_NAMING_BAR, type TestedWithApp } from '../mcpTestTally';
import { longDate } from '../dateText';
import { PRIVACY_PATH } from '../pagePaths';
import { LIVE_MAP_TITLE } from '../liveWording';
import { AI_EXAMPLE_EXCHANGE, AI_EXAMPLE_QUESTION, FEATURE_WAYS as W, PAGE_CARDS, cardWords } from '../featureInventory';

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
export type { FeatureCardCopy } from '../featureInventory';
import type { FeatureCardCopy } from '../featureInventory';

/** The About page's headline (CIV-1206 D), a sentence, so it stays sentence case. CIV-4684 question A (accuracy first, AGENTS.md,
 *  Ryan 2026-12-09): Atlas maps schedules, so it no longer says "actually runs". */
/** CIV-5753 (Ryan, 2026-12-14: "scheduled" "ignores that we have live data too"; settled from the marketing panel's top
 *  picks under questions-routing "Marketing wording never goes to Ryan"): where Live shows (FEATURES.live, the switch the
 *  Live card shows on), a line covers both sources, the schedules for every agency and Live's recordings only for the
 *  agencies it records. Off, the line stays schedules only, as Live isn't offered there. The one clause every such line uses. */
const LIVE_AGENCIES = `for the agencies ${PRODUCT_NAMES.live} records`;
const LIVE_RAN = 'where vehicles ran late or close together';
export const LIVE_RAN_CLAUSE = `${LIVE_AGENCIES}, ${LIVE_RAN}`;
// CIV-5753: Ryan vetoed the long Live headline ("LMFAO OMFG "and for the agenvcies atlas live records""), then picked his own
// line, word for word (2026-12-15): "There's the schedule. Then there's what happens on the street." It covers schedules and
// Live's recordings without a qualifier; Live's scope stays in the line under it (aboutIntro).
const ABOUT_HEADLINE_LINE = 'There’s the schedule. Then there’s what happens on the street.';
export const aboutHeadline = (_live: boolean): string => ABOUT_HEADLINE_LINE;
export const ABOUT_HEADLINE = aboutHeadline(FEATURES.live);
/** The About hero's line under the headline (CIV-5753): the panel's top pick where Live shows, else ATLAS_MAP_SUMMARY. */
export const aboutIntro = (live: boolean): string => live ? `Atlas puts every agency’s published schedules on one map, by frequency, time of day and place, and adds ${LIVE_RAN} ${LIVE_AGENCIES}.` : ATLAS_MAP_SUMMARY;
export const ABOUT_INTRO = aboutIntro(FEATURES.live);

/** What Atlas is, in one line: the About page's hero. Its home is shared/pageNames, so the search descriptions use it too. */
export { ATLAS_MAP_SUMMARY } from '../pageNames';

/** The About page's closing section heading, above ATLAS_INTRO_TEXT (CIV-1733). */
export const ABOUT_CLOSER_HEADING = 'Built for looking closer.';

// CIV-5375: the "Where the Data Comes From" section's words live in the central feature file with the cards.
export { DATA_SOURCE_TITLE, dataSourceText } from '../featureInventory';

/** For Transit Planners: the hero's line (CIV-1788), the seven cards in a planner's workflow order (CIV-1710) and the demo card. */

/** CIV-5108: About's product cards' heading (Editorial under CIV-4304), above the research row; it counts the cards shown. */
export const aboutProductsHeading = (cards: number): string => {
  const n = countWord(cards);
  return `${n.charAt(0).toUpperCase()}${n.slice(1)} ways to look at transit service.`;
};

/** The map in one line: For Planners' opening sentence, and About's map product card (CIV-5108, Editorial under CIV-4304). */
// CIV-5190 (Ryan picked 1): "is scheduled to run".
export const ATLAS_MAP_ONE_LINE = 'See how often every route is scheduled to run, at every hour, across every agency in the region.';

export const PLANNERS_COPY = {
  // CIV-5753: where Live shows, the opening line adds Live's recordings for the agencies it records.
  intro: `${FEATURES.live ? `${ATLAS_MAP_ONE_LINE.replace(/\.$/, '')}, and ${LIVE_RAN_CLAUSE}.` : ATLAS_MAP_ONE_LINE} It’s built for agency planners, consultants and city and regional staff.`,
  cards: {
    frequency: W.frequencyMap.planners,
    dayTime: W.dayTimeMaps.planners,
    agencies: W.agencyPages.planners,
    beforeAfter: W.schedules.planners,
    vehiclesNeeded: W.fleet.planners,
    delays: W.lateness.planners,
    share: W.mapExport.planners,
  } satisfies Record<string, FeatureCardCopy>,
  demo: 'We’ll explore your network with you and show how the map can back up your next service review.',
};

/** For Researchers: the three cards (History is beta only) and the demo card. Its hero line is ATLAS_INTRO_TEXT. */
export const RESEARCHERS_COPY = {
  cards: {
    history: W.history.researchers,
    compareCities: W.compare.researchers,
    cite: W.mapExport.researchers,
  } satisfies Record<string, FeatureCardCopy>,
  demo: 'We’ll explore your research question with you and show how the map can back up your next study.',
};

/**
 * Atlas Studio for AI assistants (CIV-3254): the feature page and its About card. Every word is proposed, waiting on
 * Ryan's word-for-word OK (Strategy's contents list: examples, coverage, hosted only, the privacy line,
 * never overstated). Counts come from their shared sources: `agencies` from coverageAgenciesText.
 */

export const AI_ASSISTANT_COPY = {
  // CIV-4633 (Editorial, 2026-12-08, CIV-4304 rule; Ryan: "but ai sounds like we offer a ai assistant"): the reader's own
  // AI tool, in the words of Ryan's hosted card ("your existing workplace AI solutions"), never "your AI assistant".
  intro: 'Add Atlas to the AI tools your team already uses. Ask how often a route is scheduled to run and get figures from the same published schedules as the map, with the hours they cover and the date the schedule runs to.',
  cards: {
    ask: W.mcp.mcpAsk,
    example: W.mcp.mcpExample,
    covers: W.mcp.mcpCovers,
    hosted: W.mcp.mcpHosted,
  } satisfies Record<string, FeatureCardCopy>,
  // CIV-5713 (Ryan, 2026-12-14: "the fact we ever said "except 26 agencies whose data terms don't allow Atlas to pass their
  // data on to other tools" in a actual marketing card is insane"): a marketing card never names left-out agencies or data
  // terms; "most of" keeps it true. The exclusions stay in the Docs and the tool's own answers.
  coverage: (agencies: string): FeatureCardCopy => ({ title: 'Answers for Most of the Map', text: `Answers cover most of the ${agencies} agencies on the Atlas map.` }),
  /**
   * CIV-4220 (Ryan, 2026-12-05: "should we list what AIs it works with based on what we have tested"): the AI apps it has
   * been tested with, each with its questions asked, read from the CIV-4221 tally (MCP_TEST_TALLY), never typed here.
   * Proposed wording, waiting on Ryan's OK. CIV-4287: shown only once an app qualifies; the last sentence states that bar.
   */
  tested: (apps: readonly { app: string; questions: string }[]): FeatureCardCopy => ({
    title: 'Tested in These AI Apps',
    text: `So far we’ve asked the tool real questions in ${joinList(apps.map(a => `${a.app} (${a.questions})`))}. We list an AI app here once it gets at least ${Math.round(MCP_APP_NAMING_BAR.rightShare * 10)} in 10 right across ${MCP_APP_NAMING_BAR.questions} different questions.`,
  }),
  /**
   * CIV-5376 (Ryan, 2026-12-13): the dev-only "Tested with" mock, each planner app with its latest round's score from the
   * tally (testedWithApps), never typed here. Proposed wording, waiting on Ryan's OK.
   */
  testedWith: (apps: readonly TestedWithApp[]): FeatureCardCopy => ({
    title: 'Tested With',
    text: `Our latest test round in each AI app: ${joinList(apps.map(a => `${a.app}, ${a.passed} of ${a.scored} answers right (${longDate(a.date)})`))}. We add an app here once we’ve tested it.`,
  }),
  access: 'It’s open by invitation while we test it. Ask us for a link and we’ll help you connect your AI tool.',
  // CIV-5809 (Editorial, 2026-12-14, picked 1: after the demo card's text): the plain privacy line that replaces the removed
  // privacy card, in the removed card's approved words (the manager, 2026-12-15: new words wait for Ryan); its link opens the
  // Privacy Policy's Atlas MCP section.
  privacy: { text: 'We keep the questions asked through the tool, and delete yours if you ask.', link: 'delete yours if you ask', href: `${PRIVACY_PATH}#mcp` },
  /** The About page's card, on the same switch as the page (FEATURES.aiAssistant). */
  aboutCard: W.mcp.about,
};

/**
 * CIV-4543: the MCP's product page in Product's plan (comment 5c937023): seven cards down to five, every word from
 * AI_ASSISTANT_COPY. The dated real answer folds into Ask in Your Own Words as its example, without asking the question twice; the coverage line closes What
 * It Can Answer; the tested card shows only once an app qualifies (CIV-4287). No new headings (Editorial).
 */
export const mcpProductCopy = (coverage: FeatureCardCopy, tested: FeatureCardCopy | null) => {
  // CIV-5327: the cards and their order are the feature inventory's list for the page (PAGE_CARDS.mcp); Ask carries the
  // dated answer and What You Can Ask the coverage line. CIV-5692 (Ryan, 2026-12-14: "should this one be at the bottom by the
  // demo card"): the tested card is the page's last card, just above the demo card (`closing`), not among the others.
  const cards = PAGE_CARDS.mcp.flatMap((card): FeatureCardCopy[] => {
    const words = cardWords(card);
    // CIV-5712: the real question and answer shown as asked, never told in a sentence about them.
    if (card.way === 'mcpAsk') return [{ title: words.title, text: words.text, exchange: AI_EXAMPLE_EXCHANGE }];
    if (card.way === 'mcpCovers') return [{ title: words.title, text: `${words.text} ${coverage.text}` }];
    return [words];
  });
  return { intro: AI_ASSISTANT_COPY.intro, cards: cards satisfies FeatureCardCopy[], closing: tested, demo: AI_ASSISTANT_COPY.access, demoNote: AI_ASSISTANT_COPY.privacy };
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
/**
 * CIV-5790 (Ryan, second time: ""about" on all3 is not much better", "like we can use a different word for each if we want",
 * "based on the tool u know"): each product card's link says what you do next with that tool. Panel picks (run in-session,
 * 2026-12-14), settled by Editorial; each still leads to the product's page, not into the product.
 */
export const PRODUCT_CARD_LINKS = {
  live: `Take a look at ${LIVE_MAP_TITLE}`,
  studio: `See what ${PAGE_NAMES.studio} does`,
  mcp: 'See how to connect',
} as const;

export const PRODUCT_SUBHEADINGS = {
  live: 'See where transit is running right now.',
  studio: 'Look closer at one agency’s service, route by route.',
  mcp: 'Ask your AI tool about Atlas’s transit data.',
} as const;

export const LIVE_PRODUCT_COPY = {
  intro: `${PAGE_NAMES.liveProduct} shows where vehicles are right now, and where service runs late or bunches up.`,
  cards: {
    now: W.liveMap.live,
    gaps: W.bunching.live,
    week: W.lateness.live,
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
    fleet: W.fleet.studio,
    schedules: W.schedules.studio,
    slowest: W.slowest.studio,
    ai: W.mcp.studio,
  } satisfies Record<string, FeatureCardCopy>,
  demo: 'We’ll walk through your agency’s schedules with you and show how many vehicles each route needs and where they lose time.',
};

/**
 * CIV-5325 (Ryan, 2026-12-14): two lines on the AI assistant's product page he flagged, "could be better worded too", shown on
 * /internal/features with today's wording and Editorial's versions, the first recommended. Today's text is read from where the
 * page reads it, so the comparison can't drift.
 */
export const PRODUCT_LINE_VERSIONS: readonly { key: string; where: string; today: string; versions: readonly string[] }[] = [
  {
    key: 'mcpAccess',
    where: `${PAGE_NAMES.aiAssistant} product page, the line on how to get access`,
    today: AI_ASSISTANT_COPY.access,
    versions: [
      'The tool is open by invitation while we test it. Ask for a link and we’ll set it up with you.',
      'We’re testing it with a small group for now. Ask for an invitation and we’ll help you connect.',
      'Open by invitation during testing. Ask for a link and we’ll set it up with you.',
    ],
  },
  {
    key: 'mcpAsk',
    where: `${PAGE_NAMES.aiAssistant} product page, the “${W.mcp.mcpAsk.title}” card`,
    today: W.mcp.mcpAsk.text,
    versions: [
      `Ask in plain words, such as “${AI_EXAMPLE_QUESTION}” The answer gives Atlas’s figures and says where each one comes from.`,
      `Type the question as you’d say it, such as “${AI_EXAMPLE_QUESTION}” You get the figures and where they come from.`,
      `No special commands. Ask something like “${AI_EXAMPLE_QUESTION}” and the answer names its figures and sources.`,
    ],
  },
];

