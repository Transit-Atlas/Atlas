import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// CIV-3236 (#1964): the MCP release takes Studio's files from where Studio reads them, in every workflow that builds it,
// so the daily refresh's release no longer drops the TTC comparison Studio shows.
const root = join(import.meta.dirname, '../..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe("the MCP release and Studio's files (CIV-3236)", () => {
  it("reads Studio's private studio/files/ folder when MCP_LIVE_BUCKET is set", () => {
    const src = read('mcp/releaseMcpFiles.ts');
    expect(src).toContain('STUDIO_FILES_PREFIX');
    expect(src).toContain('process.env.MCP_LIVE_BUCKET');
  });
  it('every workflow step that publishes the MCP files sets MCP_LIVE_BUCKET (the dry run keeps its read-only keys)', () => {
    for (const wf of ['.github/workflows/rebuild-release.yml', '.github/workflows/refresh-feeds.yml', '.github/workflows/vercel-daily-deploy.yml']) {
      const text = read(wf);
      const steps = text.split('- name: ').filter(s => s.includes('mcp/releaseMcpFiles.ts') && !s.includes('--dry-run'));
      expect(steps.length, wf).toBeGreaterThan(0);
      for (const s of steps) expect(s, wf).toContain('MCP_LIVE_BUCKET: atlas-mcp-live');
    }
  });
});
