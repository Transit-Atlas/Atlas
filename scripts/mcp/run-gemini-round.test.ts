import { describe, expect, it } from 'vitest';
import { MAX_TOKENS, SYSTEM_PROMPT } from './run-api-round';
import { addUsage, cacheRate, costUsd, extractAnswer, extractToolCalls, requestBody, zeroTokens, type Interaction } from './run-gemini-round';

const sample: Interaction = {
  id: 'i1', status: 'completed',
  steps: [
    { type: 'thought' },
    { type: 'mcp_server_tool_call', name: 'route_frequency', arguments: { agency: 'ttc', route: '504' } },
    { type: 'mcp_server_tool_result', name: 'route_frequency', content: [{ type: 'text', text: '{}' }] },
    { type: 'mcp_server_tool_call', name: 'find_route', arguments: { q: '99' } },
    { type: 'model_output', content: [{ type: 'text', text: 'Every 5 minutes.' }] },
  ],
  usage: { total_input_tokens: 1000, total_cached_tokens: 800, total_output_tokens: 100, total_thought_tokens: 50 },
};

describe('CIV-4974 Gemini round', () => {
  it('prices by kind of token, cached part billed at the cache rate', () => {
    const t = { input: 1_000_000, output: 1_000_000, cache_read: 500_000 };
    expect(costUsd('gemini-4-carbon', t)).toBeCloseTo(0.5 * 4 + 20 + 0.5 * 0.2);
    expect(costUsd('gemini-4-neon', t)).toBeCloseTo(0.5 * 3 + 15 + 0.5 * 0.15);
    expect(costUsd('gemini-3.1-flash-lite', t)).toBeCloseTo(0.5 * 0.25 + 1.5 + 0.5 * 0.025);
    expect(() => costUsd('nope', t)).toThrow();
  });
  it('cache rate is cached over input; thought tokens count as output', () => {
    const t = zeroTokens();
    addUsage(t, sample.usage);
    expect(t).toEqual({ input: 1000, output: 150, cache_read: 800 });
    expect(cacheRate(t)).toBeCloseTo(0.8);
    expect(cacheRate(zeroTokens())).toBe(0);
    addUsage(t, undefined);
    expect(t.input).toBe(1000);
  });
  it('extracts tool calls and the answer', () => {
    expect(extractToolCalls(sample)).toEqual([{ name: 'route_frequency', input: { agency: 'ttc', route: '504' } }, { name: 'find_route', input: { q: '99' } }]);
    expect(extractAnswer(sample)).toBe('Every 5 minutes.');
    expect(extractAnswer({ output_text: 'x' })).toBe('x');
  });
  it('sends the same prompt and cap, no thinking, no streaming', () => {
    const b = requestBody('gemini-4-neon', 'Q?', 'https://x/mcp');
    expect(b.system_instruction).toBe(SYSTEM_PROMPT);
    expect(b.generation_config).toEqual({ max_output_tokens: MAX_TOKENS });
    expect(b.tools).toEqual([{ type: 'mcp_server', name: 'atlas_studio', url: 'https://x/mcp' }]);
    expect(JSON.stringify(b)).not.toMatch(/thinking|stream"/);
  });
});
