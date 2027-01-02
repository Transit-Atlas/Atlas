import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { GATE_FLAGS } from '../releaseDiffRules';
import { activeGateApprovals, applyOverrides, expiredGateApprovalLines, gateOverridesForRun, parseGateOverrides, readGateApprovals, withGateApprovals, type GateApproval } from '../releaseDiffOverrides';
import { pipelineRunDateYmd } from '../pipelineTimeZone';
import type { GateFlag } from '../releaseDiffRules';

// CIV-5222: Ryan's approved holds live in config/gate-approvals.json so a scheduled run lets them through.
const approvals = readGateApprovals();
const DATE = /^\d{4}-\d{2}-\d{2}$/;

describe('config/gate-approvals.json (CIV-5222)', () => {
  it('every entry names a known agency and gate flag, quotes Ryan, links its Linear item and has dates', () => {
    for (const a of approvals) {
      const where = `${a.slug}:${a.flag}`;
      expect(existsSync(join(import.meta.dirname, '..', '..', 'config', 'agencies', `${a.slug}.json`)), where).toBe(true);
      expect(GATE_FLAGS as readonly string[], where).toContain(a.flag);
      expect(a.quote?.trim(), `${where} has no quote of Ryan's words`).toBeTruthy();
      expect(a.linear, where).toMatch(/^CIV-\d+$/);
      expect(a.approved, where).toMatch(DATE);
      expect(a.expires, where).toMatch(DATE);
      expect(a.expires >= a.approved, where).toBe(true);
    }
  });

  // CIV-5457: an approval given ahead of a change was deleted a month early, when an earlier change of the same agency went live. Each one
  // here stays in the file to the end of its `until` day, whatever else goes live before. Drop the line with the approval, after that day.
  const KEEP_UNTIL = [{ slug: 'ncsu-wolfline', flag: 'headway-shift', until: '20270118' }]; // the term schedule is back on January 11
  it('keeps an approval given for a later change until that change has had its days to go live', () => {
    const missing = KEEP_UNTIL.filter(k => pipelineRunDateYmd() <= k.until && !approvals.some(a => a.slug === k.slug && a.flag === k.flag && a.expires.replaceAll('-', '') >= k.until));
    expect(missing).toEqual([]);
  });

  it('lists each agency and flag once', () => {
    const pairs = approvals.map(a => `${a.slug}:${a.flag}`);
    expect(new Set(pairs).size).toBe(pairs.length);
  });
});

describe('the gate takes active approvals (CIV-5222)', () => {
  const approval = (slug: string, flag: string, expires: string): GateApproval => ({ slug, flag, quote: '1', linear: 'CIV-1', approved: '2026-12-01', expires });
  const red = (slug: string, flag: GateFlag['flag']): GateFlag => ({ slug, flag, level: 'red', message: 'm' } as GateFlag);

  it('skips an entry past its expiry, and keeps one expiring today', () => {
    const list = [approval('a', 'headway-shift', '2026-12-11'), approval('b', 'headway-shift', '2026-12-12')];
    expect(activeGateApprovals(list, '20261212').map(a => a.slug)).toEqual(['b']);
  });

  // CIV-7937: an expired line used to fail this file, which stopped every merge check the day after. It lets nothing through, so it is said instead.
  it('names each expired entry, and none on its last day', () => {
    const list = [approval('a', 'headway-shift', '2026-12-11'), approval('b', 'line-lost', '2026-12-12')];
    expect(expiredGateApprovalLines(list, '20261212')).toEqual([expect.stringContaining('ignored: a:headway-shift (CIV-1, expired 2026-12-11)')]);
    expect(expiredGateApprovalLines(list, '20261211')).toEqual([]);
  });

  it('a run after every approval in the file has expired lets none through, and says so for each', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(gateOverridesForRun([], '20990101').allow).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(approvals.length);
    warn.mockRestore();
  });

  it('allows the approved flag only, and logs the approval it used', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const overrides = withGateApprovals(parseGateOverrides([]), [approval('a', 'headway-shift', '2027-01-11')]);
    const result = applyOverrides([red('a', 'headway-shift'), red('a', 'drop'), red('b', 'headway-shift')], overrides);
    expect(result.blocked).toEqual(['a', 'b']);
    expect(result.flags.filter(f => f.allowed).map(f => `${f.slug}:${f.flag}`)).toEqual(['a:headway-shift']);
    expect(log.mock.calls.flat().join('\n')).toContain('Gate approval used: a:headway-shift (CIV-1, Ryan: "1"');
    log.mockRestore();
  });

  it('keeps --allow pairs and the rest of argv as they were', () => {
    const overrides = withGateApprovals(parseGateOverrides(['--allow', 'c:drop', 'ttc']), [approval('a', 'headway-shift', '2027-01-11')]);
    expect(overrides.allow).toEqual(['c:drop', 'a:headway-shift']);
    expect(overrides.rest).toEqual(['ttc']);
  });
});

describe('an approval for an agency the registry lacks (CIV-5222)', () => {
  it('never stops a publish; a hand-typed --allow for one still does', async () => {
    const { unknownOverrideSlugs } = await import('../releaseDiffOverrides');
    const approval: GateApproval = { slug: 'gone', flag: 'headway-shift', quote: '1', linear: 'CIV-1', approved: '2026-12-01', expires: '2027-01-11' };
    const overrides = withGateApprovals(parseGateOverrides(['--allow', 'typo:drop']), [approval]);
    expect(unknownOverrideSlugs(overrides, ['ttc'])).toEqual(['--allow typo:drop: unknown agency']);
  });
});
