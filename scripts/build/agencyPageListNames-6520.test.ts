import { expect, it } from 'vitest';
import fixtures from '../../shared/__tests__/fixtures/lists-kept-as-main-6520.json';
import { agencyPageSummary } from './agencyPageSummary';

// CIV-6520: an agency page's own route file has no agency on its rows, so the page has to add it for a route list line kept by name.
it.each([
  ['colts::41|Weekday|amPeak', 'am', /61\D+75/],
  ['colts::41|Weekday|midday', 'midday', /61\D+120/],
  ['camtran::7|Weekday|midday', 'midday', /^Irregular$/],
] as const)('the agency page says what the route list says (%s)', (key, column, words) => {
  const agency = key.split('::')[0];
  const features = (structuredClone(fixtures[key].features) as unknown as Array<{ properties: Record<string, unknown> }>).map(f => ({ ...f, properties: { ...f.properties, agencySlug: undefined } }));
  const route = (slug: string) => agencyPageSummary(features as unknown as Parameters<typeof agencyPageSummary>[0], slug, null).routes[0];
  expect(route(agency).text?.[column]?.replace(/\u2060/g, '')).toMatch(words);
  expect(route('another-agency').text?.[column] ?? '').not.toMatch(words);
  expect(route(agency)[column]).toBe(route('another-agency')[column]);
});
