/**
 * Region → country lookup, for deriving which countries Atlas currently covers
 * from the agency registry's existing `region` field, without a per-agency
 * `country` field (a bigger migration across all agency configs — tracked as a
 * follow-up in docs/roadmap/TECHNICAL.md § Data Quality).
 *
 * Every region value currently in use (Canadian provinces/territories, US
 * states + DC) maps here. Add one entry per new country's first agency —
 * proportional to the config work already done when adding that agency.
 */
const REGION_TO_COUNTRY: Record<string, string> = {
  // Canada
  'Alberta': 'Canada',
  'British Columbia': 'Canada',
  'Manitoba': 'Canada',
  'New Brunswick': 'Canada',
  'Newfoundland': 'Canada',
  'Newfoundland and Labrador': 'Canada',
  'Northwest Territories': 'Canada',
  'Nova Scotia': 'Canada',
  'Ontario': 'Canada',
  'Prince Edward Island': 'Canada',
  'Quebec': 'Canada',
  'Saskatchewan': 'Canada',
  'Yukon': 'Canada',
  // United States (50 states + DC)
  'Alabama': 'United States',
  'Alaska': 'United States',
  'Arizona': 'United States',
  'Arkansas': 'United States',
  'California': 'United States',
  'Colorado': 'United States',
  'Connecticut': 'United States',
  'Delaware': 'United States',
  'Florida': 'United States',
  'Georgia': 'United States',
  'Hawaii': 'United States',
  'Idaho': 'United States',
  'Illinois': 'United States',
  'Indiana': 'United States',
  'Iowa': 'United States',
  'Kansas': 'United States',
  'Kentucky': 'United States',
  'Louisiana': 'United States',
  'Maine': 'United States',
  'Maryland': 'United States',
  'Massachusetts': 'United States',
  'Michigan': 'United States',
  'Minnesota': 'United States',
  'Mississippi': 'United States',
  'Missouri': 'United States',
  'Montana': 'United States',
  'Nebraska': 'United States',
  'Nevada': 'United States',
  'New Hampshire': 'United States',
  'New Jersey': 'United States',
  'New Mexico': 'United States',
  'New York': 'United States',
  'North Carolina': 'United States',
  'North Dakota': 'United States',
  'Ohio': 'United States',
  'Oklahoma': 'United States',
  'Oregon': 'United States',
  'Pennsylvania': 'United States',
  'Rhode Island': 'United States',
  'South Carolina': 'United States',
  'South Dakota': 'United States',
  'Tennessee': 'United States',
  'Texas': 'United States',
  'Utah': 'United States',
  'Vermont': 'United States',
  'Virginia': 'United States',
  'Washington': 'United States',
  'Washington DC': 'United States',
  // CIV-5351: the census name the coverage grid's state list used for the same place.
  'District of Columbia': 'United States',
  'West Virginia': 'United States',
  'Wisconsin': 'United States',
  'Wyoming': 'United States',
  // Mexico
  'Jalisco': 'Mexico',
  // France (région names as used in config/agencies/*.json)
  'Auvergne-Rhône-Alpes': 'France',
  'Bourgogne-Franche-Comté': 'France',
  'Bretagne': 'France',
  'Centre-Val de Loire': 'France',
  'Corse': 'France',
  'Grand Est': 'France',
  'Hauts-de-France': 'France',
  'Île-de-France': 'France',
  'Normandie': 'France',
  'Nouvelle-Aquitaine': 'France',
  'Occitanie': 'France',
  'Pays de la Loire': 'France',
  "Provence-Alpes-Côte d'Azur": 'France',
  // Belgium (for candidates; none live yet)
  'Brussels': 'Belgium',
  'Brussels-Capital': 'Belgium',
  'Flanders': 'Belgium',
  'Wallonia': 'Belgium',
  // Spain (for candidates; none live yet)
  'Basque Country': 'Spain',
  'Catalonia': 'Spain',
  'Community of Madrid': 'Spain',
  'Madrid': 'Spain',
};

/** Other names people use for a country ("US", "USA", "America"). */
const COUNTRY_ALIASES: Record<string, string[]> = { 'united states': ['us', 'usa', 'america', 'united states of america'], canada: ['ca'] };

/** Whether a typed country ("US", "U.S.A.", "united states") names the catalog's country. */
export function sameCountry(country: string | null, query: string): boolean {
  if (!country) return false;
  const q = query.trim().toLowerCase().replace(/\./g, '');
  const c = country.toLowerCase();
  return c === q || (COUNTRY_ALIASES[c] ?? []).includes(q);
}

export function countryForRegion(region: string | null | undefined): string | null {
  if (!region) return null;
  return REGION_TO_COUNTRY[region] ?? null;
}

/**
 * Every region the table maps to the country (in table order), for callers that test membership in one country.
 * Keep it: only the population study in Transit-Atlas/Atlas-Population reads it (populationStudyReads-5836.test.ts).
 */
export function regionsOfCountry(country: string): string[] {
  return Object.keys(REGION_TO_COUNTRY).filter(region => REGION_TO_COUNTRY[region] === country);
}
