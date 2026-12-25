import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { memoryStore } from '../shared/mcpMemoryStore';
import { withFeedCredits } from './toolHelpers';
import { MCP_ANSWER_NOTES } from './answerNotes';

// CIV-5282 (Atlas-Internal#1641): an answer naming STM and REM carried STM's credit alone, and Haiku gave it for REM.
const licence = { url: 'https://example.org/licence', attribution: 'required' as const, name: 'CC BY 4.0' };
const fairfax = JSON.parse(readFileSync(new URL('../config/agencies/fairfax.json', import.meta.url), 'utf8')).dataLicense;
describe('a credit says which agencies it is for (CIV-5282)', () => {
  data.useStore(memoryStore({ catalog: [
    { slug: 'stm', name: 'STM', region: 'Quebec', dataLicense: licence },
    { slug: 'rem', name: 'REM', region: 'Quebec' },
    { slug: 'fairfax', name: 'Fairfax Connector', region: 'Virginia', dataLicense: fairfax },
  ] } as never));
  it('an answer naming an agency the credit is not for says whose it is', async () => {
    const out = await withFeedCredits({ agencies: [{ agency: 'STM' }, { agency: 'REM' }] }) as Record<string, unknown>;
    expect(out.creditFor).toEqual(['STM: Schedules provided by STM under the [CC BY 4.0](https://example.org/licence).']);
    expect(String(out.creditNote)).toContain(MCP_ANSWER_NOTES.creditForOnly);
  });
  it("Fairfax's own words stay word for word, link the Connector's site and are called a required credit, not advice", async () => {
    const out = await withFeedCredits({ agency: 'Fairfax Connector' }) as Record<string, unknown>;
    expect(out.credit).toBe('Visit [fairfaxconnector.com](https://www.fairfaxcounty.gov/connector/) for more information');
    expect(String(out.creditNote)).toContain(MCP_ANSWER_NOTES.creditOwnWords(['Fairfax Connector']));
    expect(String((await withFeedCredits({ agency: 'STM' }) as Record<string, unknown>).creditNote)).not.toContain('web pages');
  });
  it("one credited agency's answer reads as before; an uncredited one gets no credit", async () => {
    const one = await withFeedCredits({ agency: 'STM' }) as Record<string, unknown>;
    expect(one.creditFor).toBeUndefined();
    expect(one.credit).toBe('Schedules provided by STM under the [CC BY 4.0](https://example.org/licence).');
    expect(await withFeedCredits({ agency: 'REM' })).toEqual({ agency: 'REM' });
  });
});
