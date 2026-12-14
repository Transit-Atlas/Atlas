import { useEffect } from 'react';
/**
 * CIV-5327: the one place to see and check how Atlas talks about each feature (Ryan, 2026-12-12: "have a sinlge page where we
 * have for example the title for each feature then can have either one (or even multiple different ways) we speak/describe
 * each feature"). Every feature with its short and long versions and every wording the site shows today side by side, each
 * marked with the pages that show it, then each page's cards in order. Everything comes from shared/featureInventory.ts,
 * the list the pages render from. Dev server only.
 */
import DocsPageLayout from '../components/ui/DocsPageLayout';
import ChatExchange from '../components/ui/ChatExchange';
import { PAGE_LEAD } from '../components/ui/PageSection';
import { PageTitle, SectionTitle } from '../components/ui/PageTitle';
import Card from '../components/ui/Card';
import {
  FEATURE_INVENTORY_COPY as C, FEATURE_WAYS, FEATURES_INVENTORY, PAGE_CARDS, PAGE_CARD_SIZE, cardWords, featurePageName, pagesShowingWay,
  type FeatureCardCopy, type FeaturePage, type PageCard,
  PAGE_JOBS, type PageJob, isPublicFeature, FEATURE_OTHER_VERSIONS, JOB_OTHER_VERSIONS, type PageCardSize } from '../../shared/featureInventory';
import { tabTitle } from '../../shared/pageNames';
import { PRODUCT_LINE_VERSIONS } from '../../shared/noticeCopy/marketingCards';
import cardLineAlternatives from '../../shared/noticeCopy/cardLineAlternatives.json';

/** CIV-5551: the copy panel's other scored wordings, kept as data (cardLineAlternatives.json) so the text guards read only the lines pages show. */
const CARD_LINE_ALTERNATIVES: readonly { id: string; where: string; alternatives: readonly { label: string; text: string; reason: string }[] }[] = cardLineAlternatives;

const pages = (list: readonly FeaturePage[]) => (list.length ? list.map(featurePageName).join(', ') : C.noPage);
const sizeText = (page: keyof typeof PAGE_CARD_SIZE): string => {
  const s: PageCardSize = PAGE_CARD_SIZE[page];
  return s.size === 'mini' ? `${C.sizes.mini}, ${C.sizes[s.picture]}` : C.sizes.full;
};
const MUTED = 'text-[var(--text-muted)]';

function Wording({ label, title, text, shownOn, exchange }: { label: string; title?: string; text: string | null; shownOn?: string; exchange?: FeatureCardCopy['exchange'] }) {
  return (
    <Card tone="surface" padding="tight">
      <p className={`text-xs ${MUTED}`}>{label}</p>
      {title && <p className="mt-1 font-semibold">{title}</p>}
      {/* CIV-5712: a card with a real question and answer shows them as asked, as its page card does. */}
      {exchange ? <ChatExchange {...exchange} /> : <p className={`mt-1 text-sm leading-6 ${text ? '' : MUTED}`}>{text ?? C.notWritten}</p>}
      {shownOn && <p className={`mt-2 text-xs ${MUTED}`}>{C.usedOn}: {shownOn}</p>}
    </Card>
  );
}

export default function InternalFeaturesPage() {
  useEffect(() => { document.title = tabTitle(C.title); }, []);
  return (
    <DocsPageLayout width="wide">
      <PageTitle>{C.title}</PageTitle>
      <p className={PAGE_LEAD}>{C.lead}</p>
      {FEATURES_INVENTORY.map(f => {
        const ways = Object.entries((FEATURE_WAYS as Record<string, Record<string, FeatureCardCopy> | undefined>)[f.key] ?? {});
        return (
          <section key={f.key} className="mt-10">
            <SectionTitle>{f.name}</SectionTitle>
            {!isPublicFeature(f.state) && <p className={`text-sm ${MUTED}`}>{C.notPublic}</p>}
            <p className={`mt-1 text-sm ${MUTED}`}>
              {C.columns.state}: {C.states[f.state]} · {C.columns.today}: {pages(f.today)} · {C.columns.home}: {f.home ? featurePageName(f.home) : C.noPage}{f.homeNote ? ` (${f.homeNote})` : ''} · {C.columns.also}: {pages(f.also)}
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Wording label={C.short} text={f.short} />
              <Wording label={C.long} text={f.long} />
              {ways.map(([key, w]) => <Wording key={key} label={C.ways} title={w.title} text={w.text} exchange={w.exchange} shownOn={pages(pagesShowingWay(f.key, key))} />)}
            </div>
            {ways.length === 0 && <p className={`mt-2 text-sm ${MUTED}`}>{C.noWays}</p>}
            {FEATURE_OTHER_VERSIONS[f.key]?.length ? (
              <details className="mt-2 text-sm">
                <summary className={MUTED}>{C.otherVersions}</summary>
                <ul className="mt-1 list-disc pl-5 leading-6">
                  {FEATURE_OTHER_VERSIONS[f.key]!.map(v => <li key={v.short}><strong className="font-medium">{v.short}</strong> {v.long}</li>)}
                </ul>
              </details>
            ) : null}
          </section>
        );
      })}
      <SectionTitle className="mt-14">{C.jobs}</SectionTitle>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {(Object.entries(PAGE_JOBS) as [FeaturePage, readonly PageJob[]][]).map(([page, jobs]) => (
          <Card key={page} tone="surface" padding="tight">
            <p className="font-semibold">{featurePageName(page)}</p>
            <ul className="mt-1 list-disc pl-5 text-sm leading-6">
              {jobs.map(j => { const f = FEATURES_INVENTORY.find(x => x.key === j.feature); return <li key={j.text}>{j.text} <span className={MUTED}>({C.jobLinksTo} {f?.home ? featurePageName(f.home) : C.noPage})</span></li>; })}
            </ul>
            {JOB_OTHER_VERSIONS[page]?.length ? (
              <details className="mt-2 text-sm">
                <summary className={MUTED}>{C.otherVersions}</summary>
                {JOB_OTHER_VERSIONS[page]!.map(set => <ul key={set.join('|')} className="mt-1 list-disc pl-5 leading-6">{set.map(line => <li key={line}>{line}</li>)}</ul>)}
              </details>
            ) : null}
          </Card>
        ))}
      </div>
      <SectionTitle className="mt-14">{C.pageCards}</SectionTitle>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {(Object.entries(PAGE_CARDS) as [FeaturePage, readonly PageCard[]][]).map(([page, cards]) => (
          <Card key={page} tone="surface" padding="tight">
            <p className="font-semibold">{featurePageName(page)}</p>
            <p className={`text-xs ${MUTED}`}>{sizeText(page as keyof typeof PAGE_CARD_SIZE)}</p>
            <ol className="mt-1 list-decimal pl-5 text-sm leading-6">
              {cards.map(c => <li key={`${c.feature}.${c.way}`}>{cardWords(c).title}</li>)}
            </ol>
          </Card>
        ))}
      </div>
      <SectionTitle className="mt-14">{C.productLines}</SectionTitle>
      {PRODUCT_LINE_VERSIONS.map(line => (
        <Card as="section" key={line.key} tone="surface" padding="tight" className="mt-4">
          <p className={`text-sm ${MUTED}`}>{line.where}</p>
          <p className="mt-2 text-sm"><strong className="font-medium">{C.today}:</strong> {line.today}</p>
          <p className={`mt-2 text-sm ${MUTED}`}>{C.versions}</p>
          <ol className="mt-1 list-decimal pl-5 text-sm leading-6">{line.versions.map(v => <li key={v}>{v}</li>)}</ol>
        </Card>
      ))}
      <SectionTitle className="mt-14">{C.cardLines}</SectionTitle>
      <p className={`mt-1 text-sm ${MUTED}`}>{C.cardLinesLead}</p>
      {CARD_LINE_ALTERNATIVES.map(line => (
        <Card as="section" key={line.id} tone="surface" padding="tight" className="mt-4">
          <p className="text-sm font-medium">{line.id}</p>
          <p className={`text-xs ${MUTED}`}>{line.where}</p>
          <ul className="mt-2 list-disc pl-5 text-sm leading-6">
            {line.alternatives.map(a => <li key={a.label}>{a.text} <span className={MUTED}>({a.label}: {a.reason})</span></li>)}
          </ul>
        </Card>
      ))}
    </DocsPageLayout>
  );
}
