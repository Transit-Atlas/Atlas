/**
 * CIV-3197: explain_method gives Atlas's own explanation of a method, word for word from the Docs page
 * (docsMethods.generated.ts, generated from src/pages/AboutDocsPage.tsx), so an assistant explains a figure in Atlas's words
 * instead of guessing a cause (#1944).
 */
import { DOCS_PATH, SITE_URL } from '../shared/rules/paths';
import { DOCS_METHOD_TOPICS } from './docsMethodTopics';
import { DOCS_METHOD_TEXT } from './docsMethods.generated';
import type { Args } from './toolHelpers';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { inputError } from '../shared/mcpInputError';
import { DEFAULT_CUTOFFS, bunchedText, gappedText } from '../shared/liveCutoffs';

// CIV-5849 (#1788/#1632): two Docs entries paraphrase a rule the tools state otherwise, so the handler composes those
// sentences from the tools' own shared source and leaves every other entry word for word. Live: bunched and gapped
// apart, as route_reliability and route_now define them (shared/liveCutoffs), never the Docs glossary's merged
// Bunching. Frequency/Glossary: the route figure reads its slower direction's main stretch plus its consistent
// branches (route_service's periodsRead in mcp/tools.ts), not a branch figure that never sets the route's; the hub
// and consistent-only facts the Docs page adds stay.
const BUNCHING_DOCS = 'Bunching is when the gap between vehicles is under 2 min, or more than twice the scheduled gap.';
const ROUTE_RATING_DOCS = 'A route’s line colour and filter result come from its slowest direction. Where a direction’s branches run together along a shared stretch of at least 5 stops and 1 km, Atlas reads that stretch as one, and its figure is the direction’s. Each branch gets its own figure on the route card but doesn’t set the route’s. Where the branches share no such stretch, as at a hub, Atlas reads each branch that runs consistently through the time period, and the slowest one sets the result. A branch that doesn’t run consistently through the period is left out.';
const ROUTE_RATING_EXPLAIN = 'A route’s line colour and filter result come from its slowest direction: that direction’s main stretch plus its consistent branches. Where a direction’s branches run together along a shared stretch of at least 5 stops and 1 km, Atlas reads that stretch as one, and its figure is the direction’s. Each branch also gets its own figure on the route card. Where the branches share no such stretch, as at a hub, Atlas reads each branch that runs consistently through the time period, and the slowest one sets the result. A branch that doesn’t run consistently through the period is left out.';

const explainText = (key: string, text: string): string =>
  key === 'live'
    ? text.replace(BUNCHING_DOCS, `Bunched: ${bunchedText(DEFAULT_CUTOFFS.bunchedWithinMin)}\nGapped: ${gappedText(DEFAULT_CUTOFFS.gappedFactor)}`)
    : key === 'frequency' || key === 'glossary'
      ? text.replace(ROUTE_RATING_DOCS, ROUTE_RATING_EXPLAIN)
      : text;

export const docsHandlers: Record<string, (args: Args) => unknown> = {
  explain_method: ({ topic }) => {
    const t = DOCS_METHOD_TOPICS.find(x => x.key === String(topic ?? ''));
    if (!t) throw inputError(`No topic "${topic}". Topics: ${DOCS_METHOD_TOPICS.map(x => x.key).join(', ')}.`);
    return {
      topic: t.key, about: t.about, text: explainText(t.key, DOCS_METHOD_TEXT[t.key]),
      note: MCP_ANSWER_NOTES.docsWords,
      // CIV-5273 (Atlas-Internal#1632): Bunching is the two kinds of gap together; the Live tools give each apart, so this
      // gives each in the tools' own words (route_reliability's and route_now's definitions), never a merged one.
      ...(t.key === 'live' ? { pastService: MCP_ANSWER_NOTES.livePastService, bunchedAndGapped: { bunched: bunchedText(DEFAULT_CUTOFFS.bunchedWithinMin), gapped: gappedText(DEFAULT_CUTOFFS.gappedFactor), note: MCP_ANSWER_NOTES.bunchingParts } } : {}),
      docsLink: `${SITE_URL}${DOCS_PATH}#${t.sections[0] ?? 'glossary'}`,
    };
  },
};
