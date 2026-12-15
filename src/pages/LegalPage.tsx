import type { ReactNode } from 'react';
import AppLink from '../components/ui/AppLink';
import { TEXT_LINK } from '../styles';
import { CONTACT_EMAIL, mailto } from '../../shared/contact';
import SiteContact from '../components/SiteContact';
import DocsPageLayout, { DOCS_PARAGRAPH_GAP } from '../components/ui/DocsPageLayout';
import { PageTitle, SectionTitle } from '../components/ui/PageTitle';
import { fillLegalTokens, parseLegalMarkdown, type LegalDoc, type LegalParagraph } from '../lib/legalMarkdown';
import privacySource from '../../docs/legal/PRIVACY.md?raw';
import termsSource from '../../docs/legal/TERMS.md?raw';
import { SCROLL_BELOW_HEADER } from '../styles';

type LegalDocument = 'terms' | 'privacy';

/** The page text has one source: docs/legal/TERMS.md and docs/legal/PRIVACY.md, bundled at build time. */
export const LEGAL_DOCS: Record<LegalDocument, LegalDoc> = {
  privacy: parseLegalMarkdown(fillLegalTokens(privacySource)),
  terms: parseLegalMarkdown(fillLegalTokens(termsSource)),
};

const CONTACT_PREFIX = mailto('');

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section id={id} className={SCROLL_BELOW_HEADER}><SectionTitle level="item" className="mb-2">{title}</SectionTitle><div className={DOCS_PARAGRAPH_GAP}>{children}</div></section>;
}

function Inline({ paragraph }: { paragraph: LegalParagraph }) {
  return <>{paragraph.map((part, i) => {
    if (part.type === 'em') return <em key={i}>{part.text}</em>;
    if (part.type === 'link') return <AppLink key={i} className={TEXT_LINK} to={part.href}>{part.text}</AppLink>;
    return part.text;
  })}</>;
}

/** The Contact section keeps the shared site contact block: its sentence, then the email link on its own line. CIV-5117: it is
 * the one place each page shows the address (other mentions link here), and the address shown is the shared CONTACT_EMAIL (LegalPage.test fails if the markdown's address differs; the page never throws for it). */
function Contact({ id, title, paragraphs }: { id: string; title: string; paragraphs: LegalParagraph[] }) {
  const [sentence, linkLine] = paragraphs;
  const link = linkLine?.length === 1 && linkLine[0].type === 'link' ? linkLine[0] : null;
  if (paragraphs.length !== 2 || sentence.some(part => part.type !== 'text') || !link || !link.href.startsWith(CONTACT_PREFIX)) {
    throw new Error('The legal Contact section must be one plain sentence, then one line with only the contact email link');
  }
  return (
    <SiteContact id={id} title={title} subject={decodeURIComponent(link.href.slice(CONTACT_PREFIX.length))} linkLabel={CONTACT_EMAIL}>
      {sentence.map(part => part.text).join('')}
    </SiteContact>
  );
}

export default function LegalPage({ document }: { document: LegalDocument }) {
  const doc = LEGAL_DOCS[document];
  return (
    <DocsPageLayout
      contents={{ title: doc.title, items: doc.sections.map(({ id, title }) => ({ id, label: title })) }}
      articleClassName="text-sm leading-relaxed text-[var(--text-dim)]"
    >
      {/* CIV-5761: the title, its "Last updated" line and the intro are one block, so the intro starts one paragraph gap
          under the date line (Ryan: "is the spacding off here between paras"), not a section gap. */}
      <div className={DOCS_PARAGRAPH_GAP}>
        <header><PageTitle className="text-[var(--text-primary)]">{doc.title}</PageTitle><p className="mt-3">{doc.updated}</p></header>
        {doc.intro.map((paragraph, i) => <p key={i}><Inline paragraph={paragraph} /></p>)}
      </div>
      {doc.sections.map(section => section.id === 'contact'
        ? <Contact key={section.id} {...section} />
        : <Section key={section.id} id={section.id} title={section.title}>{section.paragraphs.map((paragraph, i) => <p key={i}><Inline paragraph={paragraph} /></p>)}</Section>)}
    </DocsPageLayout>
  );
}
