import { describe, expect, it } from 'vitest';
import { liveRouteTitleLabel } from '../liveReportData';
import { routeLabels } from '../../../shared/format';

// The Live report title is parsed into short and long parts once and labelled by routeLabels (shared/format.ts),
// so it reads as the map card does: the number or code bold, the name lighter, leading zeros dropped.
describe('liveRouteTitleLabel', () => {
  it('keeps the number-first title it already split', () => {
    expect(liveRouteTitleLabel('504 King', '504')).toEqual({ primary: '504', secondary: 'King', text: '504 — King' });
  });
  it('drops leading zeros, whether the title kept them or already dropped them', () => {
    expect(liveRouteTitleLabel('2 Barton', '02')).toEqual({ primary: '2', secondary: 'Barton', text: '2 — Barton' });
    expect(liveRouteTitleLabel('02 Barton', '02')).toEqual({ primary: '2', secondary: 'Barton', text: '2 — Barton' });
  });
  it('puts a letter code first when the title is the long name alone', () => {
    expect(liveRouteTitleLabel('Church', 'J')).toEqual({ primary: 'J', secondary: 'Church', text: 'J — Church' });
  });
  it('shows a name that already holds its letter code once', () => {
    expect(liveRouteTitleLabel('Viva Blue', 'blue')).toEqual({ primary: 'Viva Blue', text: 'Viva Blue' });
  });
  it('reads the title number when the address is a feed id, not the route number', () => {
    expect(liveRouteTitleLabel('2 Barton', '5780')).toEqual({ primary: '2', secondary: 'Barton', text: '2 — Barton' });
  });
  it('leaves a name-first title whole under a feed id address', () => {
    expect(liveRouteTitleLabel('Viva Blue', '60102')).toEqual({ primary: 'Viva Blue', text: 'Viva Blue' });
  });
  // CIV-6166: with the route's own names (the file's routeName), the title is the map card's, nothing parsed. Seven live titles
  // read otherwise when parsed: Burlington files its routes by route id (372 is its 2), and YRT's Viva titles repeat the line.
  it('labels the route by its own names when the file has them, as the map card does', () => {
    expect(liveRouteTitleLabel('2 Brant', '372', { shortName: '2', longName: 'Brant' })).toEqual(routeLabels({ shortName: '2', longName: 'Brant' }));
    expect(liveRouteTitleLabel('2 Brant', '372', { shortName: '2', longName: 'Brant' }).text).toBe('2 — Brant');
    expect(liveRouteTitleLabel('purple A VIVA PURPLE A', '60301', { shortName: 'purple A', longName: 'VIVA PURPLE A' })).toEqual(routeLabels({ shortName: 'purple A', longName: 'VIVA PURPLE A' }));
  });
});

