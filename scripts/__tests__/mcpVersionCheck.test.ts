import { describe, expect, it } from 'vitest';
import { compareBuilds, hostedBuild, versionLine, type Git } from '../../mcp/versionCheck';

// CIV-3259: the Mac MCP says whether it runs the same MCP code as the hosted one.
const A = 'a'.repeat(40), B = 'b'.repeat(40);
/** A fake git: `files` is what differs in the MCP's code; `ancestor` says which commit is older. */
const fakeGit = (o: { files?: string[]; ancestor?: 'hosted' | 'local' | null; known?: boolean }): Git => args => {
  if (args[0] === 'cat-file') { if (o.known === false) throw new Error('missing'); return ''; }
  if (args[0] === 'merge-base') { const [, , a] = args; if ((o.ancestor === 'hosted' && a === B) || (o.ancestor === 'local' && a === A)) return ''; throw new Error('no'); }
  if (args[0] === 'diff') return (o.files ?? []).join('\n');
  return '';
};

describe('Mac and hosted MCP versions (CIV-3259)', () => {
  it('the same commit, by full or short sha, is the same', () => {
    expect(compareBuilds(A, A.slice(0, 7), fakeGit({})).state).toBe('same');
  });
  it('commits that differ only outside the MCP code give the same answers', () => {
    const c = compareBuilds(A, B, fakeGit({ files: [] }));
    expect(c.state).toBe('same-code');
    expect(versionLine(c)).toMatch(/same answers/);
  });
  it('warns when the MCP code differs, and says which side is ahead', () => {
    const ahead = compareBuilds(A, B, fakeGit({ files: ['mcp/liveNowTools.ts'], ancestor: 'hosted' }));
    expect(ahead).toMatchObject({ state: 'differs', mac: 'ahead' });
    expect(versionLine(ahead)).toMatch(/^Warning: .*hosted one doesn't yet/);
    const behind = compareBuilds(A, B, fakeGit({ files: ['shared/liveNow.ts'], ancestor: 'local' }));
    expect(versionLine(behind)).toMatch(/pull main/);
  });
  it("can't compare without both commits, or a hosted commit this checkout lacks", () => {
    expect(compareBuilds(null, B, fakeGit({})).state).toBe('unknown');
    expect(compareBuilds(A, null, fakeGit({})).state).toBe('unknown');
    expect(versionLine(compareBuilds(A, B, fakeGit({ known: false })))).toMatch(/fetch first/);
  });
  it("reads the hosted commit from /health?check=1, and nothing that isn't a sha", async () => {
    const f = (body: unknown) => (async () => Response.json(body)) as unknown as typeof fetch;
    expect(await hostedBuild('https://x', f({ ok: true, build: B }))).toBe(B);
    expect(await hostedBuild('https://x', f({ ok: true, build: null }))).toBeNull();
    expect(await hostedBuild('https://x', (async () => { throw new Error('down'); }) as unknown as typeof fetch)).toBeNull();
  });
});
