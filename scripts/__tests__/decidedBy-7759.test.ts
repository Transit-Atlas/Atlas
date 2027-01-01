import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { atlasInternalDir, atlasInternalForTests } from '../lib/atlasInternal';
import { decidedBy, decidedProblems, deciderByLine, decisionsIn } from '../ops/decidedBy';
import { ATLAS_INTERNAL_DIR, hitLines, loadChunks, search } from '../ops/findRule';
import { decidedByProblems } from '../ops/ruleScopeCheck.mjs';

// CIV-7759 (Ryan, December 28, 2026): "we need to keep track of who makes what decisions right".
const entry = (date: string, id: string, ...lines: string[]) => [`### ${date} — A zebra rule (${id})`, ...lines, '- Rule: zebras cross', ''].join('\n');
const said = (line: string) => decidedProblems('2026-12.md', entry('2026-12-28', 'CIV-1', line));

describe('who decided each decision', () => {
  it('takes the fixed line, and more after it', () => {
    for (const l of ['- Decided by: Ryan', '- Decided by: Strategy, under CIV-1', '- Decided by: Strategy, under CIV-1. Ryan is told before it merges.', '- Decided by: Strategy, under CIV-1 (December 27)', '- Decided by: the Costs chat, under CIV-1', '- Decided by: the manager, under CIV-1']) expect(said(l), l).toEqual([]);
  });
  it('fails a new entry with nobody named, or named another way, and never prints its title', () => {
    for (const l of ['- Scope: x', '- Decided by:', '- Decided by: Strategy', '- Decided by: Admin, under CIV-1', '- Decided by: the Admin chat, under CIV-1', '- Decided by: the Costs chat', '- Decided by: Costs, under CIV-1', '- Decided by: not recorded', '- Settled by Strategy, not Ryan', '- Decided by: Ryan\n- Decided by: Strategy, under CIV-1']) {
      expect(said(l), l).toEqual([expect.stringMatching(/^2026-12\.md:1 /)]);
      expect(said(l)[0]).not.toContain('zebra');
    }
  });
  it('leaves entries before December 28 alone', () => {
    expect(decidedProblems('2026-12.md', entry('2026-12-27', 'CIV-1'))).toEqual([]);
  });

  const log = `# Log\n\n${entry('2026-12-28', 'CIV-3', '- Decided by: Strategy, under CIV-3. Told.')}${entry('2026-12-20', 'CIV-2', '- Decided by: Ryan')}${entry('2026-12-19', 'CIV-1')}`;
  it('reads who decided for every line, and lists one\'s decisions over a time', () => {
    expect(deciderByLine(log).get(5)).toBe('Strategy, under CIV-3. Told.');
    expect(deciderByLine(log).get(10)).toBe('not recorded');
    expect(decidedBy(decisionsIn(log), 'strategy', '2026-12-28', '2026-12-28').map(d => d.items)).toEqual([['CIV-3']]);
    expect(decidedBy(decisionsIn(log), 'Strategy', '2026-12-01', '2026-12-27')).toEqual([]);
  });

  it('find-rule and the list both say it, and the list names what isn\'t recorded', () => {
    const home = mkdtempSync(join(tmpdir(), 'decided-home-')), dir = join(home, ATLAS_INTERNAL_DIR);
    try {
      mkdirSync(join(dir, 'docs/product/decisions'), { recursive: true });
      writeFileSync(join(dir, 'docs/product/decisions/2026-12.md'), log);
      const [hit] = search(loadChunks(home, home), 'zebras cross', 8);
      expect(hitLines(hit)[1]).toMatch(/^ {3}Decided by: /);
      const out = execFileSync(resolve('node_modules/.bin/tsx'), ['scripts/ops/who-decided.ts', 'Strategy', '--from', '2026-12-01', '--to', '2026-12-28', '--log'], { encoding: 'utf8', env: { ...process.env, ATLAS_INTERNAL_DIR: dir } });
      expect(out).toContain('Strategy decided 1 from 2026-12-01 to 2026-12-28');
      expect(out).toContain('Not recorded who decided 1 more in that time');
      expect(out).not.toContain('CIV-2');
      // The check Atlas-Internal runs on each push.
      writeFileSync(join(dir, 'docs/product/decisions/2026-12.md'), entry('2026-12-28', 'CIV-1'));
      const r = spawnSync(process.execPath, ['scripts/ops/ruleScopeCheck.mjs', dir], { encoding: 'utf8' });
      expect(r.status).toBe(1);
      expect(r.stdout + r.stderr).toContain('line=1::2026-12.md, line 1 doesn\'t say who decided it');
    } finally { rmSync(home, { recursive: true, force: true }); }
  });
});

describe.runIf(atlasInternalForTests('who made each new decision'))('the decision log in Atlas-Internal', () => {
  it('says who made every decision from December 28 on', () => {
    expect(decidedByProblems(atlasInternalDir())).toEqual([]);
  });
});
