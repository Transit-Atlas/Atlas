import { describe, expect, it } from 'vitest';
import { shortTurnTowards } from './atlasData/branches';

// #1623 (CIV-5426): TTC 510's College St short turn read "towards King": its trips keep the full run's headsign, but
// end at College St and never reach King St.
describe('a short turn is named for its end stop (#1623)', () => {
  const turn = { direction: '0', towards: 'King', to: 'Spadina Ave at College St South Side', trips: 7 };
  const turnStops = ['Spadina Station Streetcar Platform', 'Spadina Ave at Sussex Ave', 'Spadina Ave at College St South Side'];
  const fullRun = { direction: '0', stopNames: [...turnStops, 'Spadina Ave at Queen St West', 'Spadina Ave at King St West', 'Union'] };
  const back = { direction: '1', stopNames: ['Spadina Ave at King St West North Side', 'Spadina'] };
  const far = () => 1500, near = () => 150;
  it('the College St trips go to College St, and the feed\'s words stay', () => {
    expect(shortTurnTowards(turn, turnStops, [fullRun, back], far)).toEqual({ ...turn, towards: 'Spadina Ave at College St South Side', headsignSays: 'King' });
  });
  it('trips that reach a stop named for the place keep the headsign', () => {
    const full = { direction: '0', towards: 'King', to: 'Union', trips: 126 };
    expect(shortTurnTowards(full, fullRun.stopNames, [back], far)).toBe(full);
  });
  it('a place no branch of the direction passes keeps the headsign', () => {
    expect(shortTurnTowards(turn, turnStops, [back], far)).toBe(turn);
  });
  it('an end stop beside the named place keeps the headsign (MBTA 2 at Portland St @ Causeway St, by North Station)', () => {
    const beside = { direction: '0', towards: 'North Station', to: 'Portland St @ Causeway St', trips: 20 };
    const other = { direction: '0', stopNames: ['Haymarket', 'North Station'] };
    expect(shortTurnTowards(beside, ['Haymarket', 'Portland St @ Causeway St'], [other], near)).toBe(beside);
    expect(shortTurnTowards(beside, ['Haymarket', 'Portland St @ Causeway St'], [other], () => null)).toBe(beside);
  });
});
