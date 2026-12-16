// CIV-5469 (Ryan picked 1, after "what does 'live 27 min' mean" and "why is the word 'live' there"): a Live destination row reads
// "27 min apart now" over "scheduled 21 min apart" on every Live surface, from one place; the old "live 27 min" / "schedule 21 min"
// words are gone.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { liveApartText, liveLineText, scheduleLineText } from '../liveWording';

describe('Live rows say the space between vehicles (CIV-5469)', () => {
  it('reads the gap and the timetable in plain words', () => {
    expect(liveLineText({ from: null, longest: 27, median: 27 })).toBe('27 min apart now');
    expect(liveLineText({ from: 12, longest: 27, median: 20 })).toBe('12–27 min apart now');
    // CIV-6089: the route list's short form is the same amount without "now" (every row there is live already).
    expect(liveApartText({ from: 5, longest: 8, median: 6 })).toBe('5–8 min apart');
    expect(liveApartText({ from: null, longest: 27, median: 27 })).toBe('27 min apart');
    expect(liveApartText({ from: null, longest: 0.5, median: 0.5 })).toBe('30 sec apart');
    expect(scheduleLineText('21 min')).toBe('scheduled 21 min apart');
    // Follow-up (UX critic on TTC 504C): a later figure reads the same way, never "apart" then "every".
    expect(scheduleLineText('6 min until 7:25 PM, then every 12 min')).toBe('scheduled 6 min apart until 7:25 PM, then 12 min apart');
    expect(scheduleLineText('15 min until 8:57 PM, then every 30 min, with one 45 min gap')).toBe('scheduled 15 min apart until 8:57 PM, then 30 min apart, with one 45 min gap');
    expect(scheduleLineText('32 min, then every 17 from 4:37 PM')).toBe('scheduled 32 min apart, then 17 min apart from 4:37 PM');
    expect(scheduleLineText('15 min, with one 32 min gap')).toBe('scheduled 15 min apart, with one 32 min gap');
  });

  it('no source writes the old "live N min" or "schedule N min" words', () => {
    const root = join(__dirname, '../..');
    const files: string[] = [];
    const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (f === 'node_modules' || f.startsWith('.') || f === '__tests__' || f.endsWith('.test.ts') || f.endsWith('.test.tsx')) continue; if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(f)) files.push(p); } };
    for (const d of ['shared', 'src', 'mcp']) walk(join(root, d));
    expect(files.length).toBeGreaterThan(100);
    // Code only (comments may quote the old words as history): a string that starts "live N min" / "schedule N min", or a
    // template that starts "live ${" / "schedule ${".
    const code = (p: string) => readFileSync(p, 'utf8').split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    const OLD = /["'`](live|schedule) \d[\d.–]* (min|sec)\b|`(live|schedule) \$\{/;
    const hits = files.filter(p => OLD.test(code(p)));
    expect(hits.map(p => p.slice(root.length + 1))).toEqual([]);
  });
});
