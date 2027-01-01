// CIV-8120: a count says how many of its own agencies it covered, and names the rest.
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { covered } from '../ops/countCovered';

const onSite = new Set(['bata', 'path', 'rockford', 'ttc', 'yrt']);
describe('covered X of Y', () => {
  it('names each missing agency by reason, and an agency with a reason is missing even when the results hold it', () => {
    const r = covered(['bata', 'path', 'rockford', 'ttc'], ['ttc', 'bata'], { bata: 'no marks', rockford: 'in no group' }, onSite);
    expect(r).toEqual({ whole: false, lines: [
      'covered 1 of 4, missing: no marks (1): bata. not in the results, no reason given (1): path. in no group (1): rockford.',
      "Not every agency: 1 of Atlas's 5 public agencies were not on this count's list.",
    ] });
  });
  it('says none is missing only when none is, and never takes an empty list for a whole count', () => {
    expect(covered(onSite, onSite, {}, onSite)).toEqual({ whole: true, lines: ['covered 5 of 5, missing: none.'] });
    expect(covered([], ['ttc'], {}, onSite).whole).toBe(false);
  });
  it('counts an agency that is not public without naming it', () => {
    const r = covered([...onSite, 'secret'], [...onSite, 'other'], {}, onSite);
    expect(r.lines.join('\n')).not.toMatch(/secret|other/);
    expect(r.lines).toEqual(['covered 5 of 6, missing: not in the results, no reason given (1): 1 not on the public site.', 'Counted but not on its list (1): 1 not on the public site.']);
  });
  it('ends with exit 1 from the command line when one is missing, and 0 when none is', () => {
    const run = (done: string) => spawnSync(process.execPath, ['--import', 'tsx', 'scripts/ops/countCovered.ts', '--meant=ttc,yrt', `--done=${done}`], { encoding: 'utf8' });
    const short = run('ttc'), whole = run('ttc,yrt');
    expect([short.status, whole.status]).toEqual([1, 0]);
    expect(short.stdout).toContain('covered 1 of 2, missing: not in the results, no reason given (1): yrt.');
  }, 60_000);
});
