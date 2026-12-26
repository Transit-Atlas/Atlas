import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TOOLS } from './toolDefs';

// The ChatGPT round (CIV-4321) had the figures from the tools but left them out of its answers. Each line here is the
// tool text that now says what to give; a test per round fail keeps it from being trimmed away.
const desc = (name: string) => TOOLS.find(t => t.name === name)?.description ?? '';
const src = (file: string) => readFileSync(join(import.meta.dirname, file), 'utf8');

describe('tool text steers answers to what the tools return (CIV-4321 round)', () => {
  it('list_agencies is the call for "is X in Atlas?", brand names included (CIV-4324, #2219)', () => {
    expect(desc('list_agencies')).toMatch(/"is X in Atlas\?"/);
    expect(desc('list_agencies')).toMatch(/Never answer what Atlas covers from memory/);
  });
  it('schedule_changes says an unlisted route did not change and to get its figures from route_frequency (CIV-4327, #2224)', () => {
    expect(desc('schedule_changes')).toMatch(/A route that isn't listed didn't move a step/);
    expect(desc('schedule_changes')).toMatch(/call route_frequency for its own figures/);
  });
  it('a data-terms decline tells the model to point to the Atlas map, in both places it is said (CIV-4328, #2220)', async () => {
    const { MAP_STILL_SHOWS } = await import('./atlasData/catalog');
    expect(MAP_STILL_SHOWS).toMatch(/point them to the map/);
    expect(src('atlasData/catalog.ts').match(/\$\{MAP_STILL_SHOWS\}/g)).toHaveLength(2);
  });
  it("buses_needed's no-figure warning says to give today's counts too (CIV-4331, #2223; CIV-5234: for a file built before every whole minute)", () => {
    // CIV-5537: the counts are for the routes it names ("for them", "for it").
    expect(src('answerNotes.ts')).toMatch(/give today's counts for \$\{[^}]*\} \(scheduled now, and needed at the current frequency\)/);
  });
  it("routes_near says to give each route's weekday hours (CIV-4332, #2221)", () => {
    expect(desc('routes_near')).toMatch(/Give each route's weekday hours \(weekdayService\) in the answer/);
    // #1677: they are the whole route's, timed where each trip starts, never the stop's.
    expect(desc('routes_near')).toMatch(/as the whole route's: they are timed at the route's own ends, not at these stops/);
  });
});
