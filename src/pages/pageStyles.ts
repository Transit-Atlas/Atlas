/** Surfaces shared by the pages, taken from the app's own tokens (see src/styles.ts). */

export const LINK = 'text-[var(--accent)] hover:underline';
/** LINK, always underlined: links inside running text and link lists on the pages. */
export const UNDERLINED_LINK = `${LINK} underline underline-offset-2`;

/** The research stories' section headings and body paragraphs, one look each (CIV-1804). */
/** @public Read by the Atlas-Editorial research drafts (CIV-5082). */
export const STORY_HEADING = 'text-3xl sm:text-4xl font-black tracking-tight';
/** @public Read by the Atlas-Editorial research drafts (CIV-5082). */
/** CIV-5766: the lead sentence under a page's title on the agency, area, region and empty pages, one place for its gap and type. */
export const PAGE_TITLE_LEAD = 'mt-4 max-w-2xl text-base leading-7 text-[var(--text-muted)]';
/** CIV-5761 follow-up: the gap between a research story's paragraphs, in its intro, body and method alike (STORY_PARAGRAPH's mt-5). */
export const STORY_PARAGRAPH_GAP = 'space-y-5';
export const STORY_PARAGRAPH = 'mt-5 text-base leading-8 text-[var(--text-muted)]';
/** A research story's chart panel: wide rounded corners on the panel surface; each page adds its own padding (CIV-1804). */
export const STORY_CHART_PANEL = 'rounded-[2rem] border border-[var(--border-primary)] bg-[var(--bg-panel)]';
/** CIV-5532: STORY_CHART_PANEL with the padding the internal pages' charts sit in (the Analytics pages, the MCP tools scatter). */
export const CHART_PANEL_PADDED = `${STORY_CHART_PANEL} p-5 sm:p-8`;
