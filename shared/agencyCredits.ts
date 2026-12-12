import type { AgencyDataLicense } from './agencyCatalog';
import { FEED_CREDITS, type FeedCreditKey } from './feedCredits';
import { scheduleDataCredit } from './noticeCopy';
import { agencyNames, type AgencyNameInput } from './agencyName';

/** One agency's data credit (CIV-461): its name for the map pill, its licence page, and the sentence it is credited with. */
export interface AgencyCredit {
  slug: string;
  name: string;
  /** The short name the map's pill shows ("SFMTA", "Valley Metro"), never a city (CIV-4003). One brand's feeds share it ("exo", "BC Transit") and so share one pill. */
  shortName: string;
  url: string;
  text: string;
  /** Schedule sources' pill (Ryan, 2026-11-22: "The pill should just show the name of the agency"): the lists' name and place. */
  label: { primary: string; secondary?: string };
  /** The licence's short name ("CC BY 4.0"), linked to `url` when the pill opens. */
  licenceName: string | null;
  /** Wording the licence requires word for word (its own sentence, then the last-updated date it asks for), shown when the pill opens; null where it gives none. */
  words: string | null;
  /** CIV-3898: the words inside `words` the licence requires as a link, and whether it requires them in bold. */
  wordsLink?: { text: string; href: string } | null;
  wordsBold?: boolean;
  /** #1692: a credit the feed's publisher requires ("Data provided by 511.org"), linked, shown when the pill opens. */
  feedLink?: { href: string; text: string } | null;
  /** #1692: false where only the feed's publisher requires credit; the map line then shows the publisher's line (viewFeedCredits), not the agency's name. */
  byLicence?: boolean;
}

type Credited = Exclude<AgencyNameInput, string> & { slug: string; dataLicense?: AgencyDataLicense; feedCredit?: FeedCreditKey; lastRefreshedAt?: string | null };

/**
 * The credit an agency's data licence requires, read from its config (dataLicense): the licence's own sentence where it
 * gives one, else the MassDOT-style line, then its last-updated date where the licence asks for one. Null where the licence asks for none (or was not read).
 */
export function agencyCredit(a: Credited): AgencyCredit | null {
  const l = a.dataLicense;
  const feed = a.feedCredit ? FEED_CREDITS[a.feedCredit] : null;
  const feedLink = feed ? { href: feed.href, text: feed.label } : null;
  const names = agencyNames(a);
  if (l?.attribution !== 'required') {
    // #1692: the feed's publisher requires a credit though the agency's own licence does not (511.org).
    if (!feed) return null;
    return { slug: a.slug, name: a.name, shortName: names.name, url: feed.href, text: feed.label, label: names.list, licenceName: null, words: null, feedLink, byLicence: false };
  }
  const text = l.credit ?? scheduleDataCredit(a.name, l.name);
  // The licence asks for the data's last-updated date in its own words (STO): the day Atlas last took the feed.
  const updated = l.updatedLabel && a.lastRefreshedAt ? ` ${l.updatedLabel} ${a.lastRefreshedAt.slice(0, 10)}.` : '';
  return {
    slug: a.slug, name: a.name, shortName: l.creditName ?? names.name, url: l.url, text: `${text}${updated}`,
    label: names.list, licenceName: l.name ?? null, words: l.credit ? `${l.credit}${updated}` : null, feedLink, byLicence: true,
    wordsLink: l.credit && l.creditLink && l.credit.includes(l.creditLink.text) ? l.creditLink : null, wordsBold: !!l.creditBold,
  };
}

/** The credits for these agencies (all of them, or the slugs given), in the order given, each once. */
export function agencyCredits(agencies: readonly Credited[], slugs?: readonly string[]): AgencyCredit[] {
  const pick = slugs ? slugs.map(s => agencies.find(a => a.slug === s)).filter((a): a is Credited => !!a) : agencies;
  const out: AgencyCredit[] = [];
  const seen = new Set<string>();
  for (const a of pick) {
    const c = agencyCredit(a);
    if (c && !seen.has(c.slug)) { seen.add(c.slug); out.push(c); }
  }
  return out;
}


/** #1692: the feed publishers' credits (FEED_CREDITS keys) the map line shows for these agencies in view, each once. */
export function viewFeedCredits(agencies: readonly Credited[], slugs: readonly string[]): FeedCreditKey[] {
  const keys = new Set<FeedCreditKey>();
  for (const s of slugs) { const k = agencies.find(a => a.slug === s)?.feedCredit; if (k) keys.add(k); }
  return [...keys];
}
