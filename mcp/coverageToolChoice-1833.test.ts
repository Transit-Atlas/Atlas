/**
 * Atlas-Internal#1833, #1835 (CIV-5353 round b3): "what share of people in Toronto live within walking distance of
 * frequent transit" was answered from memory, and "is Hamilton better covered than Winnipeg" from compare_agencies'
 * route counts. frequent_coverage's description claims those questions, and each route-count tool sends them to it.
 */
import { describe, expect, it } from 'vitest';
import { TOOLS } from './toolDefs';

const description = (name: string) => TOOLS.find(t => t.name === name)!.description;

describe('coverage questions go to frequent_coverage (#1833, #1835)', () => {
  it('frequent_coverage claims questions about people near or within walking distance of frequent transit, from its table only', () => {
    const d = description('frequent_coverage');
    expect(d).toMatch(/any question about people near, within walking distance of or covered by frequent transit/);
    expect(d).toMatch(/never from memory, and never from route counts \(compare_agencies, rank_agencies, routes_at_frequency\)/);
  });
  it('each route-count tool says its counts are not coverage and names frequent_coverage', () => {
    for (const name of ['compare_agencies', 'rank_agencies', 'routes_at_frequency']) {
      expect(description(name), name).toMatch(/These are route counts, not how many people live near frequent service: .*call frequent_coverage instead\./);
    }
  });
});
