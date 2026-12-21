// CIV-6427 (CIV-6368 item 8b, Ryan picked "1"): typing "Saint-Denis" also finds "St-Denis", on the map's search as in the MCP.
import { describe, expect, it } from 'vitest';
import { matchesStopQuery } from '../searchResults';
import { queryStopKey } from '../../../shared/searchIndex';
import { saintFold, searchFold } from '../../../shared/searchFold';
import { stopMatchText } from '../../../shared/stopNameText';

describe('Saint, Sainte, Ste and St find each other', () => {
  it('in the map search, at the ranks of a plain match', () => {
    expect(matchesStopQuery('Saint-Denis / Jean-Talon', null, 'St-Denis')).toBe(3);
    expect(matchesStopQuery('Station Crémazie Sud (St-Denis / Crémazie)', null, 'Saint-Denis')).toBe(4);
    expect(matchesStopQuery('Ste-Catherine / Peel', null, 'sainte catherine')).toBe(3);
    expect(matchesStopQuery('St-Denis', null, 'Saint-Denis')).toBe(2);
  });
  it('while still typed partway, and never inside another word', () => {
    expect(matchesStopQuery('Saint-Denis / Jean-Talon', null, 'Sai')).toBe(3);
    expect(matchesStopQuery('Stanley / Ste-Catherine', null, 'Saint-Denis')).toBeNull();
    expect(saintFold(searchFold('Stanley Street'))).toBe('stanley street');
  });
  it('the stop index is read by the other word, which every spelling is filed under', () => {
    const sizes: Record<string, number> = { sai: 1, den: 50 };
    expect(queryStopKey('Saint-Denis', k => sizes[k])).toBe('den');
  });
  it('the MCP reads the same words', () => {
    expect(stopMatchText('Saint-Denis')).toBe(stopMatchText('St-Denis'));
  });
});
