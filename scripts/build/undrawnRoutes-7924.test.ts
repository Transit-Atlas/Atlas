/** CIV-7924: a route with trips and no line to draw is on its agency's page like any other. Real rows, Kansas City, December 28. */
import { describe, expect, it } from 'vitest';
import saved from '../../shared/__tests__/fixtures/undrawn-route-7924.json';
import { agencyPageSummary } from './agencyPageSummary';

type Rows = Parameters<typeof agencyPageSummary>[0];
const rows = (key: keyof typeof saved) => structuredClone(saved[key]) as unknown as Rows;
const page = (features: Rows) => agencyPageSummary(features, 'kcata', null);

describe('CIV-7924: routes with no line to draw', () => {
  it("lists Kansas City's 11, with its waits, beside a drawn route", () => {
    const { routes, routeCount } = page([...rows('drawn'), ...rows('undrawn')]);
    expect(routes.map(r => r.name)).toEqual(['11', '12']);
    expect(routeCount).toBe(2);
    expect(routes[0]).toMatchObject({ longName: 'Northeast-Westside', midday: 30, am: 31, pm: 30, evening: 60 });
  });
  it('counts its Saturday and Sunday service', () => {
    // Its weekday rows, given to the weekend: its own weekend buses are 62 minutes apart, which gives no wait within an hour.
    const on = (day: string) => rows('undrawn').slice(0, 2).map(f => ({ ...f, properties: { ...f.properties, day } })) as Rows;
    expect(page(on('Saturday'))).toMatchObject({ sat: true, sun: false });
    expect(page(on('Sunday'))).toMatchObject({ sat: false, sun: true });
  });
  it("leaves a drawn route's numbers alone when one of its directions has no line", () => {
    const undrawn = rows('undrawn').map(f => ({ ...f, properties: { ...f.properties, routeId: '12', routeShortName: '12' } })) as Rows;
    expect(page([...rows('drawn'), ...undrawn]).routes).toEqual(page(rows('drawn')).routes);
  });
  it("doesn't take a stop for a route", () => {
    const stop = rows('undrawn').map(f => ({ ...f, properties: { ...f.properties, stopId: '1' } })) as Rows;
    expect(page(stop).routeCount).toBe(0);
  });
});
