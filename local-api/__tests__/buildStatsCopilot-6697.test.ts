import { describe, expect, it } from 'vitest';
import { copilotEntry, copilotPlace } from '../build-stats';
import { BUILD_STATS_TOOLS } from '../../shared/buildStats';

const record = (over: Record<string, unknown> = {}) => JSON.stringify({
  type: 'session.usage_record', timestamp: '2026-12-21T18:42:10.333Z',
  data: { usage: { inputTokens: 17490, cacheReadTokens: 10752, cacheWriteTokens: 0, outputTokens: 181, accounting: { usageId: 'u1' }, ...over } },
});

describe('Build stats counts Copilot CLI (CIV-6697)', () => {
  it('is one of the tools', () => expect(BUILD_STATS_TOOLS).toContain('Copilot'));
  it('reads a usage record, taking the cached part out of its input as its own split does', () => {
    expect(copilotEntry(record())).toMatchObject({ id: 'u1', day: '2026-12-21', tokens: { input: 6738, cacheRead: 10752, cacheWrite: 0, output: 181 } });
    expect(copilotEntry(JSON.stringify({ type: 'assistant.message', timestamp: '2026-12-21T18:42:10Z', data: {} }))).toBeNull();
    expect(copilotEntry('not json "session.usage_record"')).toBeNull();
  });
  it('places a session by its workspace folder', () => {
    expect(copilotPlace('id: x\ncwd: /Users/atlas/Developer/Code/Platforms/Atlas-worktrees/admin2\ngit_root: /x\n').place).toBe('/Users/atlas/Developer/Code/Platforms/Atlas-worktrees/admin2');
    expect(copilotPlace('').place).toBeNull();
  });
});
