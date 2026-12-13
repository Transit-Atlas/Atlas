/**
 * CIV-5354: the one cleaner for place names read from official boundary files (US Census places, StatCan census
 * subdivisions), so an agency's city list says "Nashville", not "Nashville-Davidson metropolitan government (balance)".
 */

/**
 * Official names whose cleaned form is still not the name people use, keyed "Name, Region" after cleanPlaceName.
 * Each is a consolidated city-county or an official long form.
 */
export const PLACE_NAME_ALIASES: Readonly<Record<string, string>> = {
  'Nashville-Davidson, Tennessee': 'Nashville, Tennessee',
  'Athens-Clarke County, Georgia': 'Athens, Georgia',
  'Augusta-Richmond County, Georgia': 'Augusta, Georgia',
  'Louisville/Jefferson County, Kentucky': 'Louisville, Kentucky',
  'Lexington-Fayette, Kentucky': 'Lexington, Kentucky',
  'Macon-Bibb County, Georgia': 'Macon, Georgia',
  'Boise City, Idaho': 'Boise, Idaho',
  'Urban Honolulu, Hawaii': 'Honolulu, Hawaii',
  'Wood Buffalo, Alberta': 'Fort McMurray, Alberta',
};

/**
 * New York City is one Census place. Stops inside it are named by borough (the county subdivision they sit in), so a
 * borough's buses read "Queens", not "New York". Keyed by the county subdivision's base name.
 */
export const NYC_BOROUGHS: Readonly<Record<string, string>> = {
  Manhattan: 'Manhattan, New York',
  Brooklyn: 'Brooklyn, New York',
  Queens: 'Queens, New York',
  Bronx: 'The Bronx, New York',
  'Staten Island': 'Staten Island, New York',
};

/** The Census place that is split by borough. */
export const NYC_PLACE = 'New York, New York';

/**
 * A boundary file's place name as people say it: the English half of a bilingual StatCan name ("Greater Sudbury /
 * Grand Sudbury"), with no Census "(balance)" or consolidated-government suffix, then PLACE_NAME_ALIASES.
 */
export function cleanPlaceName(name: string, region: string): string {
  let n = name.split(' / ')[0].trim();
  const balance = /\s*\(balance\)$/i.test(n);
  n = n.replace(/\s*\(balance\)$/i, '')
    .replace(/\s+(unified government|metropolitan government|metro government|consolidated government)$/i, '');
  if (balance) n = n.replace(/\s+(city|town|village|municipality)$/i, '');
  const key = region ? `${n}, ${region}` : n;
  return PLACE_NAME_ALIASES[key] ?? key;
}
