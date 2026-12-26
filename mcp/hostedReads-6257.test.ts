import { describe, expect, it } from 'vitest';
import { hostedReads } from './hostedReads';
import { MCP_READS_PACKS, MCP_READS_REUSE } from '../shared/mcpSplitStore';
import { MCP_ORIGIN, MCP_WORKERS_DEV_ORIGIN } from '../shared/rules/paths';

/** CIV-6257: ten releases in four days wrote all 44,600 MCP files because GitHub's runners are refused on the custom domain. */
const from = (answers: Record<string, unknown>) => async (url: string) => {
  const body = answers[new URL(url).origin];
  return { ok: body !== undefined, status: body === undefined ? 403 : 200, json: async () => body };
};
const both = { reads: [MCP_READS_REUSE, MCP_READS_PACKS] };

describe('what the hosted MCP can read', () => {
  it("is read from the Worker's own address when the custom domain refuses the runner", async () => {
    const hosted = await hostedReads(from({ [MCP_WORKERS_DEV_ORIGIN]: both }), 0);
    expect([hosted.cannot(MCP_READS_PACKS, 'packs'), hosted.cannot(MCP_READS_REUSE, 'reused files')]).toEqual([null, null]);
  });
  it('is nothing when neither address answers, and says so rather than blaming its version', async () => {
    const why = (await hostedReads(from({}), 0)).cannot(MCP_READS_PACKS, 'packs');
    expect(why).toContain('did not answer');
    expect(why).toContain('HTTP 403');
  });
  it('is only what it lists: an older MCP is never sent packs', async () => {
    const hosted = await hostedReads(from({ [MCP_ORIGIN]: { reads: [MCP_READS_REUSE] } }), 0);
    expect(hosted.cannot(MCP_READS_REUSE, 'reused files')).toBeNull();
    expect(hosted.cannot(MCP_READS_PACKS, 'packs')).toContain('does not report reading packs');
    expect((await hostedReads(from({ [MCP_ORIGIN]: {} }), 0)).cannot(MCP_READS_PACKS, 'packs')).toContain('does not report');
  });
});
