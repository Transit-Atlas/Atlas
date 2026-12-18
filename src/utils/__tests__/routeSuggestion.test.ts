import { describe, expect, it } from 'vitest';
import { combineSuggestedRouteNames, suggestedRouteGroupKey, suggestedRouteLabelShortName } from '../routeSuggestion';

describe('suggested route grouping', () => {
  it('groups BART north/south route variants by the line name', () => {
    expect(suggestedRouteGroupKey('bart', 'Grey-N')).toBe('Grey');
    expect(suggestedRouteGroupKey('bart', 'Grey-S')).toBe('Grey');
  });

  it('does not strip directional suffixes from other agencies', () => {
    expect(suggestedRouteGroupKey('ttc', '501-N')).toBe('501-N');
  });

  it('labels a grouped BART route by the grouped name, not the feed label name', () => {
    expect(suggestedRouteLabelShortName('bart', 'Grey-N', 'Grey-N')).toBe('Grey');
    expect(suggestedRouteLabelShortName('bart', 'Grey-S', 'ignored')).toBe('Grey');
  });

  it('labels other agencies by the feed label name, even when it differs from the short name', () => {
    expect(suggestedRouteLabelShortName('ttc', '501-N', '501-N')).toBe('501-N');
    expect(suggestedRouteLabelShortName('ttc', 'route-id', '')).toBe('');
  });

  it('combines reversed directional endpoints', () => {
    expect(combineSuggestedRouteNames([
      "Oakland Int'l Airport OAK to Coliseum",
      'Coliseum to Oakland Int\'l Airport OAK',
    ])).toBe("Oakland Int'l Airport OAK ↔ Coliseum");
  });
});
