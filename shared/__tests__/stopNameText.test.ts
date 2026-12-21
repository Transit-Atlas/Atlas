import { describe, expect, it } from 'vitest';
import { placeParts, stopMatchText } from '../stopNameText';

describe('stop name matching text (CIV-1864)', () => {
  it('reads Stn and St the long way and drops punctuation', () => {
    expect(stopMatchText('Finch Stn - Bay 3')).toBe('finch station bay 3');
    expect(stopMatchText('King St. W')).toBe('king street w');
    // #1773: accents fold to their letters, hyphens to spaces.
    expect(stopMatchText('YUL Aéroport Montréal-Trudeau')).toBe('yul aeroport montreal trudeau');
    expect(stopMatchText('Station Lionel-Groulx')).toBe('station lionel groulx');
  });
  it('folds Saint, Sainte and Ste to the same token as St, and keeps St meaning Street as street', () => {
    expect(stopMatchText('Station Crémazie Sud (St-Denis / Crémazie)')).toBe('station cremazie sud street denis cremazie');
    expect(stopMatchText('Saint-Denis')).toBe(stopMatchText('St-Denis'));
    expect(stopMatchText('Sainte-Catherine')).toBe(stopMatchText('Ste-Catherine'));
    expect(stopMatchText('King Street')).toBe('king street');
    expect(stopMatchText('Saint Cloud')).toBe('street cloud');
    expect(placeParts('Saint-Denis and Crémazie')).toEqual(['street denis', 'cremazie']);
    expect(placeParts('St-Denis and Crémazie')).toEqual(placeParts('Saint-Denis and Crémazie'));
    expect(placeParts('Ste-Catherine and Saint-Laurent')).toEqual(['street catherine', 'street laurent']);
  });
  it('splits a corner into its streets', () => {
    expect(placeParts('Bathurst and Bloor')).toEqual(['bathurst', 'bloor']);
    expect(placeParts('King St & Spadina')).toEqual(['king street', 'spadina']);
    expect(placeParts('Main at Queen / Union Stn')).toEqual(['main', 'queen', 'union station']);
  });
});
