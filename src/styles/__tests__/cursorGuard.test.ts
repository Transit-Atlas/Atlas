/**
 * Cursors are set once in the shared base styles (src/styles/index.css): the hand for anything clickable (buttons,
 * links, summaries, role=button, unless disabled), the normal arrow for labels and pills on the map that are not
 * controls, and the text cursor for text someone may want to copy. Components must not set cursor by hand; the only
 * hand-set ones left are the exceptions listed below, each with its reason. A new one, or an exception that goes
 * away without updating this list, fails here. The map canvas cursor stays in mapPointer.ts (mapPointerGuard test).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src/styles/index.css'), 'utf8');

describe('the shared cursor rules (index.css)', () => {
  it('gives the hand to buttons, links, summaries and role=button, unless disabled', () => {
    expect(css).toMatch(/:where\(button,\s*a\[href\],\s*summary,\s*\[role='button'\]\):not\(:disabled\):not\(\[aria-disabled='true'\]\)\s*\{\s*cursor:\s*pointer;/);
    expect(css).toMatch(/button:disabled\s*\{\s*cursor:\s*not-allowed;/);
  });

  it('gives the normal arrow to a label that toggles no control', () => {
    expect(css).toMatch(/label:not\(\[for\]\)[^{]*:has\(input, select, textarea, button\)\)\s*\{\s*cursor:\s*default;/);
  });

  it('keeps the text cursor on copyable text and in text boxes', () => {
    expect(css).toMatch(/:where\(pre, code, textarea, input:not\(\[type='button'\]\)[^{]*\)\s*\{\s*cursor:\s*text;/);
  });

  it('keeps the one slider exception in the base styles: the time scrubber range and its thumbs', () => {
    expect(css.match(/\.time-scrubber-range[^{]*\{[^}]*cursor:\s*pointer;/g)?.length).toBeGreaterThanOrEqual(3);
  });
});

const SRC = join(import.meta.dirname, '..', '..');
const files = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return n === '__tests__' || n === 'node_modules' ? [] : files(p);
  return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
});
const TOKEN = /(?:disabled:)?cursor-(?:pointer|default|text|grab|grabbing|not-allowed|ew-resize|ns-resize|col-resize|row-resize)|cursor:\s*(?:pointer|default|text|not-allowed)|\.style\.cursor/g;
// Every hand-set cursor left in components. Most are exceptions the base rules do not cover; the last two arrived
// on main after this branch and are already covered, listed until those files are next touched. Keep this list
// exact: add an entry only with its reason, and remove it when the hand-set cursor goes.
const EXPECTED = [
  // Disabled rows and pills show the arrow, not the base not-allowed.
  'components/ui/Pill.tsx::disabled:cursor-default',
  'components/Interval/ChipMenu.tsx::cursor-default',
  'pages/mcp/mcpShared.tsx::disabled:cursor-default',
  // Whole-row navigation on a table row; no element rule covers a tr.
  'components/ui/DataTable.tsx::cursor-pointer',
  // The row is a button either way; with no handler passed it opens nothing, so it keeps the arrow.
  'components/Interval/MapContextPanel.tsx::cursor-default',
  'components/Interval/MapContextPanel.tsx::cursor-default',
  // A label wrapping the checkbox it toggles: a control label, so the hand stays.
  'components/Interval/cardUi/reportButton.tsx::cursor-pointer',
  'components/Interval/cardUi/reportButton.tsx::cursor-pointer',
  // Hover-only rows and chart parts answer the pointer but are not buttons: a div or list item with handlers.
  'components/Interval/RouteDirectionRow.tsx::cursor-pointer',
  'components/Interval/HeadwaySparkline.tsx::cursor-pointer',
  'components/charts/DotPairs.tsx::cursor-pointer',
  'components/charts/DotPairs.tsx::cursor-pointer',
  'components/charts/SplitBar.tsx::cursor-pointer',
  // Live's stretch pick is on a span and a div (pointer down), with no button or link semantics to reuse.
  'apps/live/components/RouteStrip.tsx::cursor-pointer',
  'apps/live/components/RouteStrip.tsx::cursor-pointer',
  // MapLibre marker HTML built as a string, outside the React tree the base rules reach: a clickable vehicle marker.
  'lib/mapHtml.ts::cursor: pointer',
  // The map canvas cursor's one source; guarded again by mapPointerGuard.
  'components/Interval/map/mapPointer.ts::.style.cursor',
  'components/Interval/map/mapPointer.ts::.style.cursor',
  // Chart legend button (CIV-6118) and filter summary (CIV-6119) that arrived on main after this branch: a button
  // and a summary, so the base rule already gives them the hand. Listed until those files are next touched.
  'components/ui/FigureTile.tsx::cursor-pointer',
  'pages/AnalyticsPage.tsx::cursor-pointer',
  // Arrived on main after this branch (CIV-6368 replay): text that is not a control, where the browser would show the
  // text cursor: a pill with no click of its own, and Live's stale-data badge on the map.
  'components/ui/Pill.tsx::cursor-default',
  'apps/live/routeReport.tsx::cursor-default',
  // Ryan, on the scatter chart: "it shows me th eI pointer here": the chart's own text never shows the text cursor.
  'components/charts/ScatterPlot.tsx::cursor-default',
].sort();

describe('no component sets its cursor by hand', () => {
  it('only the listed exceptions remain', () => {
    const actual = files(SRC)
      .map(p => ({ path: relative(SRC, p), text: readFileSync(p, 'utf8') }))
      .flatMap(({ path, text }) => [...text.matchAll(TOKEN)].map(m => `${path}::${m[0].replace(/\s+/g, ' ')}`))
      .sort();
    expect(actual).toEqual(EXPECTED);
  });
});
