// CIV-5497 (Ryan: "Why is the label text in this so fucking huge compared to the rest of the app?", then "the same here lol"): every
// chart's own drawn words (ticks, axis titles, point labels) read the app's text-xs token (CHART_LABEL), never a fixed size; legends
// use CHART_TEXT. A chart that sets its own font size outgrows the app's text on a computer (CIV-5394's smaller root).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../../../..');
const charts = readdirSync(join(root, 'src/components/charts')).filter(f => f.endsWith('.tsx')).map(f => `src/components/charts/${f}`);
// Charts drawn in pixels (width/height, no scaling viewBox) outside the shared folder.
const others = ['src/apps/live/components/BranchStrip.tsx'];

describe('chart words use the shared size (CIV-5497)', () => {
  it.each([...charts, ...others])('%s sets no font size of its own', file => {
    const src = readFileSync(join(root, file), 'utf8');
    expect(src.match(/fontSize=|font-size:|text-\[\d+px\]/g) ?? []).toEqual([]);
  });
});
