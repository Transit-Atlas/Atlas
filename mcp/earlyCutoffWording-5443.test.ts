/**
 * CIV-5443 (Atlas-Internal#1694): planners ask "more than 1 minute" early, and route_reliability's early_before_min said
 * "1 minute or more". The count includes a departure exactly the cut-off early, and the description now says so.
 */
import { describe, expect, it } from 'vitest';
import { earlyShareAt, latenessCounter, latenessStep } from '../shared/liveCutoffs';
import { TOOLS } from './toolDefs';

describe('early_before_min says exactly the cut-off counts as early (CIV-5443)', () => {
  it('a departure exactly the cut-off early counts; one just under it does not', () => {
    const counter = latenessCounter();
    for (const delaySec of [-60, -59, 0]) counter.add(latenessStep(delaySec));
    const c = { lateness: counter.steps(), gaps: { start: 0, counts: [] }, gapRatio: { start: 0, counts: [] } };
    expect(earlyShareAt(c, 1)!.meeting).toBe(1);
  });

  it('the tool description says the boundary counts', () => {
    const tool = TOOLS.find(t => t.name === 'route_reliability')!;
    const desc = (tool.inputSchema.properties as unknown as Record<string, { description: string }>).early_before_min.description;
    expect(desc).toContain('this many minutes or more before the scheduled time (exactly this many counts as early)');
  });
});
