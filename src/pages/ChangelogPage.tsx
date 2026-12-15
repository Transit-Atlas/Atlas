import { WhatsNewItemText } from '../components/WhatsNewItemText';
import DocsPageLayout from '../components/ui/DocsPageLayout';
import { buildChangelog } from '../lib/changelog';
import { visibleWhatsNew } from '../../shared/whatsNew';
import { FEATURES } from '../../shared/config';
import { PageTitle, SectionTitle } from '../components/ui/PageTitle';
import { PAGE_NAMES } from '../../shared/pageNames';
import { SCROLL_BELOW_HEADER } from '../styles';

export default function ChangelogPage() {
  const entries = buildChangelog(visibleWhatsNew(FEATURES.whatsNewBetaItems));

  return (
    <DocsPageLayout
      contents={{ title: PAGE_NAMES.whatsNew, items: entries.map(entry => ({ id: entry.key, label: entry.label })) }}
      articleClassName="text-sm leading-relaxed text-[var(--text-dim)]"
    >
            <header>
              <PageTitle className="text-[var(--text-primary)]">{PAGE_NAMES.whatsNew}</PageTitle>
              <p className="mt-3">What changed in Atlas.</p>
            </header>
            {entries.map(entry => (
              <section key={entry.key} id={entry.key} className={SCROLL_BELOW_HEADER}>
                <SectionTitle level="item" className="mb-2">
                  {entry.label}
                  {entry.dateLabel && <span className="font-normal text-[var(--text-dim)]"> · {entry.dateLabel}</span>}
                </SectionTitle>
                <ul className="list-disc pl-5 space-y-1">
                  {entry.items.map(item => (
                    <li key={item.text}>
                      <WhatsNewItemText item={item} leadClass="font-normal" />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
    </DocsPageLayout>
  );
}
