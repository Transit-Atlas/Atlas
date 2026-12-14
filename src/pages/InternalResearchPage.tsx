import { useEffect, useState } from 'react';
/**
 * CIV-5123 (Ryan picked a new Research page under /internal, taking over CIV-5122's removed "Every study" list; "ideally
 * minimal work to make them"): every study and dataset, newest first, with its status, date and a link to its write-up.
 * The rows come from the two indexes that already list them (Atlas-Internal studies/INDEX.md, Atlas-Editorial
 * research/INDEX.md), read by the dev server, so a new study appears once it is indexed. Dev server only; the words are in
 * shared/internalResearch.ts. CIV-5232: Atlas-Editorial's index only. CIV-5233 (Ryan: "should this be in the same card design
 * as the research cards on the homepage"): each one is the homepage's research tile (ResearchTile),
 * not a table.
 */
import DocsPageLayout from '../components/ui/DocsPageLayout';
import ResearchTile, { RESEARCH_ROW_COLUMNS } from '../components/ResearchTile';
import { PAGE_LEAD } from '../components/ui/PageSection';
import { PageTitle } from '../components/ui/PageTitle';
import { INTERNAL_RESEARCH_COPY as C, RESEARCH_INDEX_DEV_URL, newestFirst, publicResearch, type ResearchIndexResponse } from '../../shared/internalResearch';
import { tabTitle } from '../../shared/pageNames';

export default function InternalResearchPage() {
  const [data, setData] = useState<ResearchIndexResponse | null | 'failed'>(null);
  useEffect(() => { document.title = tabTitle(C.title); }, []);
  useEffect(() => {
    fetch(RESEARCH_INDEX_DEV_URL).then(r => r.json() as Promise<ResearchIndexResponse>).then(setData).catch(() => setData('failed'));
  }, []);
  return (
    <DocsPageLayout width="wide">
      <PageTitle>{C.title}</PageTitle>
      <p className={PAGE_LEAD}>{C.lead}</p>
      {data == null ? <p className={PAGE_LEAD}>{C.loading}</p>
        : data === 'failed' ? <p className={PAGE_LEAD}>{C.unavailable}</p>
          : (
            <>
              {data.missing.length > 0 && <p className="mt-3 text-sm leading-6 text-[var(--text-muted)]">{C.missing(data.missing.map(s => C.sources[s]).join(' and '))}</p>}
              <div className={`mt-6 grid gap-5 ${RESEARCH_ROW_COLUMNS}`}>
                {newestFirst(publicResearch(data.rows)).map(r => (
                  <ResearchTile key={`${r.source}:${r.path}:${r.title}`} entry={{ href: r.href, kind: r.form ?? r.kind, title: r.title, body: r.summary, linkText: C.open }} />
                ))}
              </div>
            </>
          )}
    </DocsPageLayout>
  );
}
