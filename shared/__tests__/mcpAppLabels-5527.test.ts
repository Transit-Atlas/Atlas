/**
 * CIV-5527 (Ryan picked 1: every app label reads "App · Platform"): app labels come only from shared/mcpAppLabels.ts.
 * No MCP page, column file or copy file types one: an "App · Platform" string, or an old label ("Claude Web", "Claude API").
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MCP_APP_LABEL_SEPARATOR, MCP_APP_LABELS, MCP_APPS, MCP_PLATFORMS } from '../mcpAppLabels';
import { MCP_CLIENT_LABELS, TALLY_APP_LABELS } from '../mcpTestTally';

const root = join(__dirname, '..', '..');
const pages = [
  ...readdirSync(join(root, 'src/pages')).filter(f => /^mcp.*\.tsx?$/i.test(f)).map(f => join('src/pages', f)),
  // CIV-5532: the MCP pages' parts in src/pages/mcp/.
  ...readdirSync(join(root, 'src/pages/mcp')).map(f => join('src/pages/mcp', f)),
];
// mcpTestTally.ts is left out: its TallyApp keys ('Claude API') are round ids, not labels.
const files = [...pages, 'shared/mcpDocsCopy.ts'];
const typed = [
  ...Object.values(MCP_APP_LABELS),
  ...Object.values(MCP_APPS).flatMap(a => Object.values(MCP_PLATFORMS).map(p => `${a}${MCP_APP_LABEL_SEPARATOR}${p}`)),
  'Claude Web', 'Claude API',
];

describe('App · Platform labels (CIV-5527)', () => {
  it('reads every label as App · Platform', () => {
    for (const label of [...Object.values(MCP_CLIENT_LABELS), ...Object.values(TALLY_APP_LABELS)]) expect(label).toMatch(/^[A-Za-z ]+ · (Web|API|CLI|Editor)$/);
  });
  it('no MCP page or copy file types an app label', () => {
    const offenders = files.flatMap(f => {
      const src = readFileSync(join(root, f), 'utf8');
      return [...new Set(typed)].filter(label => new RegExp(`['"\`]${label}['"\`]`).test(src)).map(label => `${f}: ${label}`);
    });
    expect(offenders).toEqual([]);
  });
});
