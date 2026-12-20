import { describe, expect, it } from 'vitest';
import { liveRouteTitleLabel } from '../liveReportData';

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
});
