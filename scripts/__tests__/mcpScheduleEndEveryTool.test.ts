/**
 * #2246 (CIV-4384): every Atlas Studio answer about an agency gives its schedule's end date (scheduleValidThrough, from
 * validThrough). A tool that takes an agency gets it from withScheduleWarning (withAgencyScheduleEnd, CIV-4391) unless
 * its handler gives its own; any other tool's handler must give it, or the tool is listed below with why.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TOOLS } from '../../mcp/toolDefs';
import * as data from '../../mcp/atlasData';
import { memoryStore } from '../../shared/mcpMemoryStore';
import { withScheduleWarning } from '../../mcp/toolHelpers';

const DIR = join(import.meta.dirname, '../../mcp');
const SOURCES = readdirSync(DIR).filter(f => f === 'tools.ts' || /^[a-zA-Z]+Tools\.ts$/.test(f)).map(f => readFileSync(join(DIR, f), 'utf8'));

/** Tools whose answers carry no one agency's schedule end date, and why. */
const NO_SCHEDULE: Record<string, string> = {
  explain_method: 'explains Atlas\'s terms and methods; no agency',
  frequent_coverage: 'metro-wide figures from one coverage run, dated in its own note; no one agency\'s schedule',
};
const takesAgency = (t: (typeof TOOLS)[number]) => 'agency' in ((t.inputSchema as { properties?: Record<string, unknown> }).properties ?? {});

const givesEnd = (block: string | null) => block != null && /validThrough\(|scheduleValidThrough|scheduleEnds/.test(block);

function handlerBlock(name: string): string | null {
  for (const src of SOURCES) {
    const at = src.search(new RegExp(`^\\s+${name}: (?:async )?\\(`, 'm'));
    if (at < 0) continue;
    const rest = src.slice(at + 1);
    const next = rest.search(/^\s{2}[a-z_]+: (?:async )?\(/m);
    return next < 0 ? rest : rest.slice(0, next);
  }
  return null;
}

describe('every tool gives the schedule end date (#2246)', () => {
  for (const t of TOOLS) {
    const { name } = t;
    if (NO_SCHEDULE[name] || takesAgency(t)) continue;
    it(name, () => {
      const block = handlerBlock(name);
      expect(block, `no handler found for ${name}`).not.toBeNull();
      expect(givesEnd(block), `${name} answers give no schedule end date`).toBe(true);
    });
  }
  it('an exempt tool takes no agency, so the wrapper never dates it', () => {
    for (const name of Object.keys(NO_SCHEDULE)) expect(takesAgency(TOOLS.find(t => t.name === name)!), name).toBe(false);
  });
  it('withScheduleWarning dates an agency answer that gives no date, and leaves others alone (CIV-4391)', async () => {
    const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20991231', center: [43.7, -79.4] as [number, number] };
    data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: [] } }));
    const h = withScheduleWarning({
      live: async () => ({ agency: 'Fixture Transit', live: null }),
      own: async () => ({ scheduleValidThrough: '2099-01-01' }),
      none: async () => ({ text: 'no agency' }),
    });
    expect(await h.live({ agency: 'Fixture Transit' })).toMatchObject({ scheduleValidThrough: '2099-12-31' });
    expect(await h.own({ agency: 'Fixture Transit' })).toMatchObject({ scheduleValidThrough: '2099-01-01' });
    expect(await h.none({})).not.toHaveProperty('scheduleValidThrough');
    expect(await h.live({ agency: 'Nowhere At All' })).not.toHaveProperty('scheduleValidThrough');
  });
});
