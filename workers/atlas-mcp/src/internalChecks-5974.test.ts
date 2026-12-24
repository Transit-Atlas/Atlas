/**
 * CIV-5974 (Ryan, 2026-12-15: "internal questions shouldnt count right here", then on MCP Analytics: "Then this too should
 * be external only right"): a call our checks make sends MCP_CHECK_HEADER and is logged as a check; no read of calls counts
 * it. The flag comes from the request, never from the question's words.
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { countedCall, isInternalCheck, isInternalCheckFor, MCP_CHECK_HEADER, MCP_LINK_KIND_AGENCY, MCP_LINK_KIND_DEFAULT, MCP_LINK_KIND_KEPT } from '../../../shared/mcpLinks';

const files = execSync('git ls-files workers shared local-api src api mcp', { encoding: 'utf8' }).split('\n')
  .filter(f => /\.(ts|tsx|mts|mjs)$/.test(f) && !/\.test\.|__tests__\//.test(f));

describe('our own check calls are never counted (CIV-5974)', () => {
  it('the flag is the header with "1", nothing else', () => {
    expect(isInternalCheck(new Headers({ [MCP_CHECK_HEADER]: '1' }))).toBe(true);
    expect(isInternalCheck(new Headers({ [MCP_CHECK_HEADER]: '0' }))).toBe(false);
    expect(isInternalCheck(new Headers())).toBe(false);
  });

  it('only an Internal link\'s check is logged as a check; every other link\'s call counts as normal', () => {
    const sent = new Headers({ [MCP_CHECK_HEADER]: '1' });
    expect(isInternalCheckFor(sent, MCP_LINK_KIND_KEPT)).toBe(true);
    for (const kind of [MCP_LINK_KIND_DEFAULT, MCP_LINK_KIND_AGENCY, null, undefined]) expect(isInternalCheckFor(sent, kind)).toBe(false);
    expect(isInternalCheckFor(new Headers({ [MCP_CHECK_HEADER]: '0' }), MCP_LINK_KIND_KEPT)).toBe(false);
    expect(isInternalCheckFor(new Headers(), MCP_LINK_KIND_KEPT)).toBe(false);
  });

  it('the condition leaves checks out, with or without the table alias', () => {
    expect(countedCall()).toBe('COALESCE(c.internal_check, 0) = 0');
    expect(countedCall('')).toBe('COALESCE(internal_check, 0) = 0');
  });

  it('every read of the calls table carries countedCall; only deletes and the insert go without', () => {
    const missing: string[] = [];
    for (const f of files) {
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (!/\b(FROM|JOIN) calls\b/.test(line) || /DELETE FROM calls/.test(line)) return;
        const reads = line.match(/\b(FROM|JOIN) calls\b/g)?.length ?? 0;
        const guarded = line.match(/countedCall\(/g)?.length ?? 0;
        if (guarded < reads) missing.push(`${f}:${i + 1}`);
      });
    }
    expect(missing).toEqual([]);
  });

  it('the hosted MCP logs the flag from the request on every call it logs, only for an Internal link', () => {
    const src = readFileSync('workers/atlas-mcp/src/index.ts', 'utf8');
    expect(src).toMatch(/'internal_check', 'token_via'\]/);
    expect(src).toMatch(/run\.check = isInternalCheckFor\(request\.headers, tester\.kind\) \? 1 : 0;/);
    expect(src.indexOf('run.check = isInternalCheckFor')).toBeLessThan(src.indexOf('handleMcp(request, env, ctx, tester, run)'));
    expect(src).not.toMatch(/check: isInternalCheck\(request\.headers\)/);
    expect(src.match(/run\.cold, run\.colo, run\.check, run\.via\)/g)).toHaveLength(2);
    expect(src).not.toMatch(/internal_check[^\n]*question/i);
  });

  it('our check scripts that call a hosted link send the header', () => {
    for (const f of ['mcp/goldenWorker.mjs', 'mcp/measureCpu.mjs']) expect(readFileSync(f, 'utf8'), f).toContain(`headers: { '${MCP_CHECK_HEADER}': '1' }`);
  });
});
