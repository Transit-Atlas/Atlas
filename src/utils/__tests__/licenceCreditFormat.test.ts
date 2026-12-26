import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-3905: agencies whose data licence sets how its credit sentence looks. Each entry quotes the clause; the credit page
// draws creditBold in bold and creditLink as a link (CIV-3898).
const REQUIRED: Array<{ slug: string; bold?: true; link?: { text: string; href: string }; clause: string }> = [
  { slug: 'cata-lansing', bold: true, link: { text: 'click here', href: 'https://www.cata.org' }, clause: 'CATA licence clause 6: "in legible bold print"' },
  { slug: 'ladot', bold: true, clause: 'LADOT DLA: "LICENSEE must state in legible bold print …"' },
  { slug: 'lyon', link: { text: 'TCL theoretical timetables database', href: 'https://data.grandlyon.com/portail/fr/jeux-de-donnees/horaires-theoriques-reseau-transports-commun-lyonnais/info' }, clause: 'Mobility Data Licence art. 5.4: the database name with "a hyperlink to the URI of the Original Database"' },
  { slug: 'fairfax', link: { text: 'fairfaxconnector.com', href: 'https://www.fairfaxcounty.gov/connector/' }, clause: 'Clause 5: "a hyperlink or reference to the Fairfax Connector website"' },
  { slug: 'metrohouston', bold: true, clause: 'METRO data use: "visually distinct and separate from surrounding text and design elements"' },
];

const licence = (slug: string) => JSON.parse(readFileSync(resolve(__dirname, `../../../config/agencies/${slug}.json`), 'utf8')).dataLicense;

describe('credit formatting a licence requires (CIV-3905)', () => {
  for (const r of REQUIRED) {
    it(`${r.slug}: ${r.clause}`, () => {
      const l = licence(r.slug);
      if (r.bold) expect(l.creditBold).toBe(true);
      if (r.link) {
        expect(l.creditLink).toEqual(r.link);
        expect(l.credit).toContain(r.link.text);
      }
    });
  }
});

// CIV-3913: licences that set the notice word for word ("shall bear the following notice"). The credit is the whole notice,
// not its first sentence; quotes are typographic, the words are the licence's own.
const REQUIRED_NOTICE: Record<string, string> = {
  sfmta: "Reproduced with permission granted by the City and County of San Francisco. The information has been provided by means of a nonexclusive, limited, and revocable license granted by the City and County of San Francisco. The City and County of San Francisco does not guarantee the accuracy, adequacy, completeness or usefulness of any information. The City and County of San Francisco provides this information “as is,” without warranty of any kind, express or implied, including but not limited to warranties of merchantability or fitness for a particular purpose, and assumes no responsibility for anyone’s use of the information.",
  cherriots: "Reproduced with permission granted by the Salem Area Mass Transit District. The information has been provided by means of a nonexclusive, limited, and revocable license granted by the Salem Area Mass Transit District. The Salem Area Mass Transit District does not guarantee the accuracy, adequacy, completeness or usefulness of any information. The Salem Area Mass Transit District provides this information “AS IS,” WITHOUT WARRANTY of any kind, express or implied, including but not limited to warranties of MERCHANTABILITY OR FITNESS FOR A PARTICULAR PURPOSE, and assumes no responsibility for anyone’s use of the information.",
  ctran: "Reproduced with permission granted by C-TRAN. The information has been provided by means of a nonexclusive, limited, and revocable license granted by C-TRAN. C-TRAN does not guarantee the accuracy, adequacy, completeness or usefulness of any information. C-TRAN provides this information “as is,” without warranty of any kind, express or implied, including but not limited to warranties of merchantability, non-infringement or fitness for a particular purpose, and assumes no responsibility for anyone’s use of the information.",
};

describe('credit sentence is the whole notice the licence requires (CIV-3913)', () => {
  for (const [slug, notice] of Object.entries(REQUIRED_NOTICE)) {
    it(slug, () => expect(licence(slug).credit).toBe(notice));
  }
});
