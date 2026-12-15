import { countText, decimalText } from './numberText';
import { HEADER_TAG_INTERNAL } from './siteMode';
import { LOADING_LABEL } from './noticeCopy/emptyStates';
import { MCP_PRODUCT_NAME, MCP_SERVER_TITLE, PAGE_NAMES } from './pageNames';
import { MCP_LINK_USAGE_DAYS, mcpTesterLink } from './mcpTesters';
import { MCP_CALL_LOG_RETENTION_MONTHS } from './rules/limits';
import { MCP_LINK_KIND_KEPT, type McpDataKind, type McpLinkKind } from './mcpLinks';
import { namedAiText, type TallyApp } from './mcpTestTally';
import { MCP_APP_LABELS, type McpAppLabelKey } from './mcpAppLabels';
import { TRAFFIC_GROUP_LABELS } from './trafficGroup';
/**
 * CIV-1900: the words on the MCP docs page (/internal/mcp). New UI text, waiting on Ryan's word-for-word OK. The tool
 * list itself is not here: the page reads it from the tool definitions (mcp/toolDefs.ts).
 */
/** Where a tester's private link goes in every setup command and step on the page (never a real link). CIV-4245 step 3: built
 * on the shared address. Not asked for: the words "<your key>". */
const MCP_LINK = mcpTesterLink('<your key>');

/** The MCP page's name: its title, and where its subpages' back links return to (shared/backLinks rule). */
const MCP_DOCS_TITLE = PAGE_NAMES.mcpDocs;

/** CIV-4927 (Ryan: "rename Outside tester to External"): the outside links' word, on the kind tabs and the Include menu (CIV-5502). */
const EXTERNAL = TRAFFIC_GROUP_LABELS.external;

export const MCP_DOCS = {
  title: MCP_DOCS_TITLE,
  // Ryan, 2026-11-22: "in the table of contents the headings should be 1 word". CIV-4535 (Ryan: "'Connect it' why not
  // just 'Connect'", "etc for the other headers too"): each section heading is its one word here, Editorial's list.
  contents: { tools: 'Tools', freshness: 'Freshness', connect: 'Connect', generate: 'Generate', testers: 'Users', analytics: 'Analytics', testing: 'Testing', externalQuestions: 'Asked', versions: 'Versions', agency: 'Agency', usage: 'Usage', tests: 'Tests', questions: 'Questions', calls: 'Calls' },
  // CIV-5775 (Ryan: "keep the old version for now too"): the old page's name in the MCP pages menu and its title, not a contents word.
  combinedPage: 'External and internal combined',
  card: `What ${MCP_PRODUCT_NAME} answers, its tools, how fresh its data is and how to connect it.`,
  intro: `${MCP_PRODUCT_NAME} lets ${namedAiText()} answer a planner’s questions from Atlas’s own data. It only reads Atlas’s published figures. It changes nothing and reaches nothing outside Atlas.`,
  // CIV-4535 A (Ryan picked a separate tools page): the list lives on /internal/mcp/tools, its title contents.tools.
  tools: {
    // CIV-4535: the rows are plain summaries, not what the AI receives. Not asked for: these words.
    intro: `Every tool ${MCP_PRODUCT_NAME} has, grouped, each with a plain summary of what it answers. The AI app reads each tool’s own, longer description, not these.`,
    // Ryan, 2026-11-22: "In the MCP page should the Tools section be a table instead", picked 1; CIV-4535 drops the Live column.
    name: 'Tool', answers: 'What it answers',
    // Ryan, 2026-11-22: "For the tools should we group them together at all on the page too"; on the options, "1" (one
    // table, a group label above each set of rows). Group names as proposed: Find, Schedules, Changes, Planning, Live.
    groups: { find: 'Find', schedules: 'Schedules', changes: 'Changes', planning: 'Planning', live: 'Live' },
    // Not asked for: "Other", for a tool no group lists yet (none today).
    other: 'Other',
  },
  // CIV-4535 B: Editorial's table; the server version sits beside the page title. CIV-4892 (Ryan: "the sentences are long
  // that is the issue"): each row cut short, same facts, for the status dots UX puts beside them.
  freshness: {
    data: 'Data', current: 'How current',
    rows: [
      { data: 'Schedules', current: 'Within a minute of each release. Answers give their hours and end date.' },
      { data: 'Live now', current: 'The last half hour recorded.' },
      { data: 'Live past', current: 'Past weeks of recordings.' },
    ],
    version: (v: string) => `Server version ${v}.`,
  },
  // CIV-4535 C (Ryan picked 1): Tools and Connect are one link card each, to their own pages, named by contents.
  testers: {
    heading: 'Testers',
    intro: 'Who has a link to the hosted server, and how much they have used it. Choose a name to see their latest questions.',
    unavailable: 'Usage couldn’t load. The admin token isn’t on this Mac, or the hosted server didn’t answer.',
    loading: LOADING_LABEL,
    none: 'No testers yet.',
    // Ryan, on the Agency tab's two empty lines: "These both say the same thing": one line per empty tab. Not asked for: these words.
    noneOfKind: (kind: string) => `No ${kind} links yet.`,
    /** Ryan, picked 1: the stopped links, folded under the working ones. Not asked for: these words. */
    notActive: (n: number) => `Not active (${countText(n)})`,
    name: 'Name', since: 'Since', calls: 'Calls', lastWeek: 'Calls, last 7 days', questions: 'Questions', questionsLastWeek: 'Questions, last 7 days', status: 'Status',
    active: 'Active', revoked: 'Link stopped',
    /** CIV-5530 (Ryan picked 1): the link dialog's two sparkline tiles. Not asked for: these words. */
    linkUsage: {
      total: () => `in ${MCP_LINK_USAGE_DAYS} days`,
      latest: (n: number) => `${countText(n)} today`,
      day: (date: string, n: number) => `${date}: ${countText(n)}`,
      partial: 'Only the latest calls are counted for this link.',
    },
    question: 'Question', tool: 'Tool', tools: 'Tools', when: 'When',
    // CIV-4623 (Ryan: "should we add tabs for permissions and for calls/questions instead"): the tab labels are the manager's
    // examples until Editorial settles them. A call count reads "route_history ×3"; a failed call keeps its mark.
    tabs: { permissions: 'Permissions', calls: 'Calls' },
    /** CIV-4819: after the first MCP_CALL_TOOLS_SHOWN tools in the call log. */
    moreTools: (n: number) => `+${n} more`,
    toolCount: (tool: string, count: number, failed: number) => `${tool}${count > 1 ? ` ×${count}` : ''}${failed ? (failed === count ? ' (failed)' : ` (${failed} failed)`) : ''}`,
    noQuestion: 'No question given',
    failed: 'failed',
    noCalls: 'No calls yet.',
    // CIV-2202 (Ryan, 2026-11-24: make and stop tester links on this page). Not asked for: these words. CIV-2944 (Ryan,
    // 2026-11-25, on a Stop link beside every row: "We don't need this beside every of them"): it sits in the tester's view.
    stop: 'Stop link',
    confirmStop: (name: string) => `Stop ${name}’s link? It stops working at once and can’t be turned back on.`,
    stopFailed: 'The link wasn’t stopped.',
    // CIV-4222 (Ryan, 2026-12-05: "I don't think any links should be hardcoded right"). Not asked for: these words.
    settings: { dailyCap: 'Calls a day', save: 'Save', failed: 'Not saved.' },
    // CIV-5323 (Ryan: "should we have an automated pill beside some of these?"): his word, as the pill and the setting.
    automated: 'Automated',
    // CIV-5529 (Ryan: "for each mcp url can we track where ppl use it", picked 1; the example "Claude · Web 80%, Codex · CLI 20%"). Not asked for: the "Used in" lead.
    apps: 'Used in',
    appShare: (app: string, share: string) => `${app} ${share}`,
    // CIV-4237 (CIV-4228's plan; Ryan: "Then group them by internal external etc too maybe idk"). Not asked for: these
    // words, the kind's keep-time beside its heading, and Internal reading the site-mode word.
    kind: 'Kind',
    kinds: { internal: HEADER_TAG_INTERNAL, agency: 'Agency', tester: EXTERNAL } satisfies Record<McpLinkKind, string>,
    // CIV-4237: Ryan's own word for the heading over the Agency and Tester tables ("internal external etc").
    kindHeading: (label: string, links: number) => `${label} (${countText(links)})`,
    // CIV-4927 (Ryan: "also rename to Retention: Forever format"): how long a kind's calls are kept, beside the tabs.
    kindKeeps: (kind: McpLinkKind) => (kind === MCP_LINK_KIND_KEPT ? 'Retention: Forever' : `Retention: ${MCP_CALL_LOG_RETENTION_MONTHS} months`),
    // CIV-4237: a link's rows, one city each with the data kinds it opens. Not asked for: these words and the note that
    // access doesn't read them yet (CIV-4238).
    rows: {
      heading: 'Extra access',
      none: 'No rows. This link gets what the public site shows.',
      stored: 'Saved with the link. Access doesn’t read them yet.',
      city: 'City',
      dataKinds: { schedules: 'Schedules', history: 'History', 'live-now': 'Live now', 'live-past': 'Live past' } satisfies Record<McpDataKind, string>,
      row: (city: string, kinds: string) => `${city}: ${kinds}`,
      add: 'Add row',
      remove: 'Remove',
      failed: 'Not changed.',
    },
    // CIV-4237: renaming keeps the link's past calls and rows. Not asked for: these words.
    rename: { label: 'New name', button: 'Rename', confirm: (from: string, to: string) => `Rename ${from} to ${to}? Its past calls and rows move with it, and the link itself doesn’t change.`, failed: 'Not renamed.' },
    // CIV-4237 (Ryan: "for internal ones at least we should store the actual url maybe too"). Not asked for: these words.
    fullLink: { label: 'Link', missing: 'This link wasn’t kept when it was made. Paste it here to keep it:', save: 'Keep link', failed: 'Not kept: that isn’t this link.' },
    newLink: {
      heading: 'New link',
      // CIV-4992 (Ryan picked 1: links can expire, 30 days by default for External and Agency, none for Internal).
      // Not asked for: these words.
      expires: 'Expires',
      expiryChoice: (days: number | null) => (days == null ? 'Never' : `${days} days`),
      name: 'Name',
      make: 'Make link',
      shownOnce: (name: string) => `${name}’s link. Copy it now, as it is shown only once.`,
      kept: (name: string) => `${name}’s link. It is kept on the link’s record, so it shows here again.`,
      failed: 'The link wasn’t made.',
      // CIV-5531: the link was made but Automated or the extra-access row didn't save. Not asked for: these words.
      extrasFailed: (name: string) => `${name}’s link was made, but Automated or Extra access wasn’t saved. Set them in its card on Users.`,
    },
  },
  // CIV-4237 (Ryan: "seeing what a transit agency employee actually used the MCP for would be useful (in a non-deceptive
  // way)"). Not asked for: these words and the column names.
  agency: {
    intro: (shown: number) => `The latest ${countText(shown)} calls from Agency links, with what was asked, the tool and the answer given.`,
    none: 'No calls from Agency links yet.',
    when: 'When', link: 'Link', question: 'Question', tool: 'Tool', answer: 'Answer',
  },
  // CIV-5502 (Ryan, 2026-12-13: "multiselect drop down? like "include" or smth with "Internal" "Automation" and "External" or
  // smth? idk"; "YEs" to the plan, External ticked by default). Not asked for: the button reading "Include: <the picks>", the
  // line where the tests have no External rounds, and the line while the hosted server doesn't send groups yet.
  include: {
    label: 'Include',
    options: { external: EXTERNAL, internal: HEADER_TAG_INTERNAL, automation: 'Automation' },
    button: (picks: string) => `Include: ${picks}`,
    noExternalTests: `Test rounds are all ours, so none count as ${EXTERNAL}. Pick ${HEADER_TAG_INTERNAL} or Automation to see them.`,
    notSplit: 'The hosted server doesn’t sort calls into these groups until its next daily update, so its figures here count every link.',
  },
  // CIV-5591 (Ryan, 2026-12-14: "should we add smth like this to the mcp page at the top too"): the site Overview's tiles with
  // the call log's equivalents; the change, shorter-period and no-earlier lines are the site's own (ANALYTICS_COPY). Not asked
  // for: these names.
  overview: {
    /** CIV-5591: the tiles' window, said the way the site's usage intro says it ("over the last 28 days"). */
    intro: (days: number) => `Use of the hosted server over the last ${days} days, from the links Include picks.`,
    /** CIV-5775: the same, on a page that shows one group of links. */
    introFor: (days: number, who: string) => `Use of the hosted server by ${who} over the last ${days} days.`,
    totals: { links: 'Links used', questions: 'Questions', calls: 'Tool calls', perQuestion: 'Calls per question', returning: 'Returning links' },
    /** CIV-5591: said instead of the tiles when the hosted call log doesn't answer, so the page never shows nothing. */
    unavailable: 'The key figures couldn’t load. The admin token isn’t on this Mac, or the hosted server didn’t answer.',
    /** The returning-links tile's second line, as the site's "of visitors". */
    returningShare: (percent: string) => `${percent} of links`,
  },
  // CIV-5775 (Ryan, picked 1: "I think we can try 1 but keep the old version for now too"): Analytics (External links) and
  // Testing (Internal links, automated runs, this Mac), and the earlier combined page kept as it was. Spec:
  // Atlas-Internal/docs/product/ANALYTICS_PAGES.md. Not asked for: these words.
  pages: {
    analyticsIntro: `People on External links: how many asked ${MCP_PRODUCT_NAME} questions, whether they came back and what they asked. Our own chats and test rounds are on Testing.`,
    testingIntro: 'Our own use: test rounds and their scores, the test questions, the hosted server’s versions and our chats’ calls, this Mac’s local server included.',
    combinedNote: 'The earlier page, with External and Internal links together. Analytics and Testing show them apart.',
    externalWho: 'External links',
    internalWho: 'Internal links',
    externalQuestionsIntro: 'The latest questions people on External links asked, newest first.',
    externalQuestionsNone: 'No External link has asked a question yet.',
    /** CIV-5772: Analytics' short list of them. */
    asked: 'Asked', link: 'Link', calls: 'Calls',
    testQuestionsLink: 'See all test questions',
  },
  // Ryan, 2026-11-22: "The MCP page could also have a chart for the usage at the bottom if we wanted too", then "Do both".
  usage: {
    heading: 'Usage',
    // CIV-2944 (Ryan, 2026-11-25: "Why not show questions and calls as two different lines"): two lines with a key, so the
    // intro no longer sends you to hover for calls. Not asked for: "and calls" in the intro and label, and the axis title.
    // CIV-4621 (Ryan: "no need to say over last x days here bc u can change and utc? lol"): days are Toronto days.
    intro: 'Questions and calls to the hosted server each day, from the links Include picks.',
    introFor: (who: string) => `Questions and calls to the hosted server each day, by ${who}.`,
    chartLabel: (days: number) => `Line chart of questions and calls per day over the last ${days} days`,
    axis: 'Per day',
    /** The hover sentence for one day. */
    day: (questions: string, calls: string) => `${questions} questions, ${calls} calls`,
    // Ryan, 2026-11-25: "do 7 days w a toggle for 14 or 28". Not asked for: these words.
    daysLabel: 'Days shown',
    // CIV-5526: a tile's total, over the days shown. Not asked for: these words.
    total: (days: number) => `in ${days} days`,
    days: (days: number) => `${days} days`,
    partial: 'The earliest days may read low. The server can’t count by day yet, and these come from each tester’s latest calls.',
    none: 'No calls in this period.',
  },
  // CIV-4221 (Ryan, 2026-12-05: "In the MCP http://localhost:5182/internal/mcp page we could list how many questoins we have
  // tested w each and the pass/fail rate if we rlly wanted", picked 1). Not asked for: these words, the Pass rate and Last round
  // columns, "Not scored", and the line on how a round gets scored.
  tests: {
    intro: 'How many test rounds each AI app has had, how many questions it was asked, and how many passed where the round was scored. Counted from the test log and the saved rounds after each one.',
    // "Scored" (CIV-4221, 2026-12-05): how many of the questions were graded, so the pass rate reads against them. Ryan approved the word (2026-12-06, picked 1).
    app: 'AI app', rounds: 'Rounds', questions: 'Questions', scored: 'Scored', passed: 'Passed', failed: 'Failed', rate: 'Pass rate', lastRound: 'Last round',
    // CIV-4927 (Ryan: "N/A instead of Nots cored"): the cells of a row with nothing scored.
    notScored: 'N/A',
    // CIV-5230 (Ryan: "in tests should there be a tab to see it by ai model too"). Not asked for: these tab and column words.
    tabsLabel: 'Test results by', // CIV-5231 (Ryan: "do we keep trac of the mcp version too for each version's accuracy"). Not asked for: these words.
    tabs: { app: 'By AI app', model: 'By AI model', version: 'By version' }, version: `${MCP_SERVER_TITLE} version`,
    model: 'AI model', cost: 'Cost logged',
    // A round that recorded no model (or version) is named so, never guessed (Ryan's brief: "not recorded").
    notRecorded: 'Not recorded',
    scoring: 'Most rounds so far were checked by reading the answers, with no pass or fail saved per question. From now on each round saves one, so the rates fill in.',
  },
  // CIV-5500 (Ryan: "So why the fuck would we not make this a section on the page"): one row per test question. Not asked for:
  // these words, the column names and the intro line.
  questions: {
    intro: 'Each test question, how often it was asked across every round and AI, and how it did, most failed first. Calls and cost average only the askings whose round saved them.',
    question: 'Question', asked: 'Times asked', calls: 'Avg calls', cost: 'Avg cost', lastAsked: 'Last asked',
    // CIV-5772: Analytics' short list and its link (the manager's words, "See all questions"); the Questions page's search box.
    recentIntro: (n: number) => `The ${n} test questions asked most recently, and how each did.`,
    search: 'Search questions',
    // CIV-5772: the Questions page's filters and its two lists (brief: "link, app, date, pass/fail where known"). Not asked
    // for: these words.
    filters: {
      date: { all: 'Any time', week: 'Last 7 days', month: 'Last 30 days' },
      result: { all: 'Any result', failed: 'Failed at least once', passed: 'Never failed' },
      allLinks: 'Every link',
      link: (name: string) => `Link: ${name}`,
    },
    testsHeading: 'Test questions',
    externalHeading: 'Asked on External links',
  },
  // CIV-4222 (Ryan, 2026-12-05: "I think we should record the chats calls somehow no?"; the manager's brief: calls per app,
  // per tool, error rate, slowest tools). Not asked for: these words and the column names.
  calls: {
    intro: 'Every tool call to the hosted server and to this Mac’s local server, all time, by the app that made it, then the most-used tools by calls and average time, with every tool in the full list.',
    /** CIV-5775: Analytics' calls, hosted only. */
    introHosted: 'Every tool call to the hosted server, all time, by the app that made it, then the most-used tools by calls and average time, with every tool in the full list.',
    unavailable: 'Call logs couldn’t load. The admin token isn’t on this Mac or the hosted server didn’t answer, and this Mac has no local log yet.',
    partial: (which: 'hosted' | 'local') => (which === 'hosted' ? 'Only this Mac’s local calls are counted, as the hosted log couldn’t load.' : 'Only the hosted server’s calls are counted, as this Mac has no local log yet.'),
    /** Ryan ("What is t", picked 1): the row for apps with only one or two calls. */
    otherApps: 'Other',
    app: 'App', tool: 'Tool', calls: 'Calls', errors: 'Errors', errorRate: 'Error rate',
    // CIV-5198 (#1523): calls answered with "no such agency, route or stop", kept out of the errors (internal page; wording pending Ryan through CIV-5199).
    badInput: 'No match', average: 'Average time', slowest: 'Slowest',
    unknownApp: 'Before app tracking',
    // CIV-5501 (Ryan picked 1: group unnamed clients as "Unknown app"; a Version tab beside App). Not asked for: the tabs' label.
    unnamedApp: 'Unknown app',
    tabsLabel: 'Calls by',
    tabs: { app: 'By app', version: 'By version' },
    beforeVersion: 'Before version tracking',
    // CIV-5498, in Ryan's words ("show the build date beside the version"): the day the version's code was committed.
    buildDate: 'Build date',
    // CIV-5773: Ryan's words "Show all versions"; the rest not asked for.
    showAllVersions: 'Show all versions',
    showFewerVersions: 'Show the latest versions',
    builds: (n: number) => (n === 1 ? '1 build' : `${n} builds`),
    hostedOnly: 'Calls to the hosted server only.',
    localTotal: (calls: string) => `This Mac’s local test server also answered ${calls} calls, not counted in this table.`,
    // CIV-4622 (Ryan: "here we can put a friendly name"): Ryan's example label. Not asked for: this word.
    checksApp: 'Atlas checks',
    ms: (ms: number) => (ms < 1000 ? `${countText(ms)} ms` : `${decimalText(ms / 1000, 1)} s`),
    // CIV-4928 (Ryan: "i was pictuirng a graph w the top 10 or smth in a scatter plot format then u can click to see the full
    // list in a popup or smth for the tools"). Not asked for: these words, and the axes (calls against average time).
    // CIV-5978 (Ryan: "should it be tools with more than x calls in the timeframe the page uses?"). Not asked for: these words.
    toolsWithCalls: (min: number, days: number) => `Tools with ${min}+ calls in ${days} days`,
    toolsWithCallsAllTime: (min: number) => `Tools with ${min}+ calls, all time`,
    noToolsWithCalls: (min: number, days: number) => `No tool had ${min} or more calls in ${days} days.`,
    noToolsWithCallsAllTime: (min: number) => `No tool has ${min} or more calls yet.`,
    allTools: (n: number) => `All ${n} tools`,
    // CIV-4927 (Ryan: "having calls there is odd why not have it beside one of th enumbers"): the last x tick, with its unit.
    callsTick: (calls: string) => `${calls} calls`,
    toolDot: (calls: number, ms: string, rate: string) => `${countText(calls)} calls, ${ms} on average, ${rate} errors`,
    none: 'No calls yet.',
  },
} as const;

/** One AI app on the setup help page: who can add the MCP there, then its steps or the one command or config to paste. */
export interface McpSetupApp {
  id: string;
  /** CIV-5527: the app's heading, "App · Platform", from the one label map (MCP_APP_LABELS). */
  label: (typeof MCP_APP_LABELS)[McpAppLabelKey];
  /** The app's name in the MCP test tally, where it has one (the web apps Ryan added by hand have none yet). */
  tallyApp?: TallyApp;
  who?: string;
  /**
   * Ryan, 2026-12-10: "they shouldnt be here unless i have tested them". Only an app Ryan has set up himself shows on
   * Connect; the rest keep their steps here, hidden, until he tests them (each has a test checklist in Linear).
   */
  tested?: true;
  /** Start to finish; a step with code shows the command to run under its words. */
  steps: readonly { text: string; code?: string }[];
}

/**
 * CIV-4287: the words on the MCP setup help page (/internal/mcp/setup). Ryan, 2026-12-05: "Do we need to add instructions
 * for claude etc for how to add atlas studio mcp to them eventually" / "and cli too" / "for all the ais", then "i think
 * these would be more like help pages than the current mcp page u know". 2026-12-06: "Why are there instructions for ones
 * we haven't tested yet", then "Yes but once we test them in meant lol not all at once but eventually we need to test
 * them all": an app is listed only once the test tally lists it, by the same filter as Studio's AI page (CIV-4220).
 * New UI text, waiting on his word-for-word OK. Not asked for: these words and the name atlas-studio.
 */
/** The MCP page's Testers section id, which the setup page links to (CIV-4494). */
export const MCP_TESTERS_SECTION_ID = 'mcp-testers';
/** The name each setup command gives the server, which the AI app then lists it by (Editorial, CIV-4494: the steps name it as shown). */
const MCP_SERVER_NAME = 'atlas-studio';

/** CIV-4922: the setup steps every command-line app shares, so each reads the same. */
const SETUP_CLI_WHO = 'Nothing else to install. This adds it for every project on your computer.';
const SETUP_CLI_ADD = 'Add the connection: in a terminal, run this, with your private link in place of the one shown:';
const SETUP_TRY = 'Ask it about a route, such as how often it runs at midday.';

export const MCP_SETUP = {
  // CIV-4535: Editorial's heading list ("Connect the MCP" → "Connect"), the same word as the MCP page's card.
  title: MCP_DOCS.contents.connect,
  contentsTitle: 'Apps',
  intro: `Each tester has a private link. These are the AI apps ${MCP_PRODUCT_NAME} has been tested in. Follow the steps for yours.`,
  // CIV-4494 (Ryan: "should this be better idk what is happening here"): say what the page is for and what to do on it.
  // Not asked for: these words (Editorial to approve).
  purpose: `This page is what a tester reads to add ${MCP_PRODUCT_NAME} to their AI app. Send it with their private link.`,
  // CIV-4535: Editorial's one-word heading ("Steps for the tester" → Setup).
  stepsHeading: 'Setup',
  link: MCP_LINK,
  // CIV-4494 (Ryan: "this page is not complete"): every tested app gets its steps from start to finish. Not asked for:
  // these words (Editorial to approve).
  apps: [
    // CIV-4922 (Ryan, 2026-12-09): Claude on the web and in the desktop app goes first ("i was doing it in claude web lol
    // oops bc i assume transit lplanners will use web tools"), and every app reads the same way ("feel like the
    // instructions for claude codex and gemini could be better and more consistently worded here"): add the connection,
    // let its tools run without asking, check it's on, ask a question. Only the commands and button labels differ, each
    // from the app's own docs or --help (claude.com/docs/connectors; code.claude.com/docs/en/permissions; Codex's MCP docs:
    // "writes" asks only for tools not marked read-only, and every Atlas tool is; gemini mcp add --help: --trust "bypass
    // all tool call confirmation prompts"). Not asked for: these words (Editorial to approve).
    {
      id: 'claude', label: MCP_APP_LABELS.claudeWeb, tallyApp: 'Claude', tested: true,
      // CIV-4998: Ryan's own steps, from his screenshots in the Admin chat (2026-12-05, Free plan, claude.ai): "in the
      // sidebar theyre called Plugins now", "It asks for permissions for each tool", and the Permissions tab's
      // "Read-only tools" menu set to Always allow ("True might be worth noting"). Labels as his screens show them.
      who: 'Any Claude plan, Free included, on claude.ai.',
      steps: [
        { text: `Add the connection: on claude.ai, select Plugins in the sidebar, then Add, then Add custom connector. Paste your private link as the Server URL and select Continue. The name fills in as ${MCP_SERVER_TITLE} and the sign-in method as No sign-in. Select Add. Your private link looks like this:`, code: MCP_LINK },
        { text: `Let its tools run without asking each time: in Plugins, open ${MCP_SERVER_TITLE} and its Permissions tab, then set the menu beside Read-only tools to Always allow.` },
        // CIV-5541 (Editorial, from the Testing chat's Claude · Web screenshot, 2026-12-13): Tool access in the chat.
        { text: `Check it’s on: the ${MCP_SERVER_TITLE} page says Connected. In a Claude chat, click +, open Connectors > Tool access and choose “Tools already loaded”, so Claude uses ${MCP_SERVER_TITLE} instead of answering from memory.` },
        { text: SETUP_TRY },
      ],
    },
    // CIV-5524 / CIV-5519 (Ryan: "can i get a gemini for web mcp link and ca nadmin add it to my acct for me"; "i wonder if
    // admin should test out chatgpt on web for me too"): both added on Ryan's own accounts on 2026-12-13 (Gemini Plus,
    // ChatGPT Free), labels as their screens showed them. Neither asked before each tool. Not asked for: these words.
    {
      id: 'chatgpt-web', label: MCP_APP_LABELS.chatgptWeb, tested: true,
      who: 'Any ChatGPT plan, Free included, on chatgpt.com.',
      steps: [
        { text: `Add the connection: on chatgpt.com, select Plugins in the sidebar, then Add, then Add custom MCP server. Name it ${MCP_SERVER_TITLE}, paste your private link under Connection (Server URL), set Authentication to No authentication, tick I understand and want to continue, and select Create as a plugin. Then select Connect ${MCP_SERVER_TITLE}. Your private link looks like this:`, code: MCP_LINK },
        { text: `Let its tools run without asking each time: nothing to set. ChatGPT’s default, Allow low-risk tools, covers them, as all of ${MCP_SERVER_TITLE}’s tools only read.` },
        // CIV-5541 (Editorial, from the A/B on CIV-5519: picked 5 of 5, plain 3 of 5): pick it before each question.
        { text: `Check it’s on: ${MCP_SERVER_TITLE} shows in Plugins. Before your question, click + in the message box and pick ${MCP_SERVER_TITLE}. Pick it again for each new question.` },
        { text: SETUP_TRY },
      ],
    },
    {
      id: 'gemini-web', label: MCP_APP_LABELS.geminiWeb, tested: true,
      who: 'Gemini on gemini.google.com, signed in with a Google account.',
      steps: [
        // CIV-5541 (Editorial): "In Gemini, open Connectors, choose + Custom, paste the Atlas Studio server URL, tick the notice and connect."
        { text: `Add the connection: in Gemini, open Connectors, choose + Custom, paste your private link as the MCP Server URL, tick the notice and connect. One-click option: open gemini.google.com/customize/connectors?mcp_url= followed by your link and the box opens filled in, but the link then sits in your browser history. Your private link looks like this:`, code: MCP_LINK },
        { text: 'Let its tools run without asking each time: nothing to set. Gemini runs them without asking.' },
        { text: `Check it’s on: Gemini says ${MCP_SERVER_TITLE} is connected and ready to use. Start your question with “Using ${MCP_SERVER_TITLE},” so Gemini uses it.` },
        { text: SETUP_TRY },
      ],
    },
    {
      id: 'claude-code', label: MCP_APP_LABELS.claudeCodeCli, tallyApp: 'Claude Code',
      who: SETUP_CLI_WHO,
      steps: [
        // CIV-5002 (Ryan: "for claude cli i think we can give ppl a single command"). Hidden until he runs it himself.
        { text: SETUP_CLI_ADD, code: `claude mcp add --transport http ${MCP_SERVER_NAME} ${MCP_LINK}` },
        { text: `Let its tools run without asking each time: start Claude Code, type /permissions and add mcp__${MCP_SERVER_NAME} as an Allow rule.` },
        { text: `Check it’s on: in the terminal, run this. ${MCP_SERVER_NAME} should show as connected.`, code: 'claude mcp list' },
        { text: SETUP_TRY },
      ],
    },
    {
      id: 'codex', label: MCP_APP_LABELS.codexCli, tallyApp: 'Codex',
      who: SETUP_CLI_WHO,
      steps: [
        { text: SETUP_CLI_ADD, code: `codex mcp add ${MCP_SERVER_NAME} --url ${MCP_LINK}` },
        { text: `Let its tools run without asking each time: in ~/.codex/config.toml, under [mcp_servers.${MCP_SERVER_NAME}], add this line:`, code: 'default_tools_approval_mode = "writes"' },
        { text: `Check it’s on: start Codex and type /mcp. ${MCP_SERVER_NAME} should be in the list.` },
        { text: SETUP_TRY },
      ],
    },
    // CIV-4287: Google moved most users to Antigravity CLI on 2026-06-18; Gemini CLI stays for these two (Google blog,
    // 2026-05-19). Antigravity CLI's steps couldn't be confirmed, so it isn't listed.
    {
      id: 'gemini', label: MCP_APP_LABELS.geminiCli, tallyApp: 'Gemini',
      who: 'Gemini Code Assist for enterprise, or a paid Gemini API key.',
      steps: [
        { text: SETUP_CLI_ADD, code: `gemini mcp add --transport http --trust ${MCP_SERVER_NAME} ${MCP_LINK}` },
        { text: 'Let its tools run without asking each time: the --trust part of that command does this.' },
        { text: `Check it’s on: start Gemini CLI and type /mcp. ${MCP_SERVER_NAME} should show as connected.` },
        { text: SETUP_TRY },
      ],
    },
  ] as const satisfies readonly McpSetupApp[],
  keepPrivate: 'The link is the key. Anyone who has it can use it, so keep it out of shared files and screenshots.',
};

/**
 * The setup page's apps: those Ryan has set up himself (`tested`, his 2026-12-10 rule: "they shouldnt be here unless i have
 * tested them"), in MCP_SETUP's order, each headed by its "App · Platform" label (CIV-5527). Whether an app is named on
 * cards and help still waits on the test tally's bar (supportedAiApps); that is a different rule.
 */
export function mcpSetupApps(): readonly (McpSetupApp & { name: string })[] {
  return MCP_SETUP.apps.flatMap(app => ('tested' in app && app.tested ? [{ ...app, name: app.label }] : []));
}
