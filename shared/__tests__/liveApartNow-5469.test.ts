// CIV-5469 (Ryan picked 1, after "what does 'live 27 min' mean" and "why is the word 'live' there"): a Live destination row reads
// "27 min apart now" over "scheduled 21 min apart" on every Live surface, from one place; the old "live 27 min" / "schedule 21 min"
// words are gone.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { liveLineText, scheduleLineText } from '../liveWording';

describe('Live rows say the space between vehicles (CIV-5469)', () => {
  it('reads the gap and the timetable in plain words', () => {
    expect(liveLineText({ from: null, longest: 27, median: 27 })).toBe('27 min apart now');
    expect(liveLineText({ from: 12, longest: 27, median: 20 })).toBe('12–27 min apart now');
    expect(scheduleLineText('21 min')).toBe('scheduled 21 min apart');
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
