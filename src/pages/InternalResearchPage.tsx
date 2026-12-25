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
import { useFetchJson } from '../hooks/useFetchJson';
import { PAGE_LEAD } from '../components/ui/PageSection';
import { PageTitle } from '../components/ui/PageTitle';
import { INTERNAL_RESEARCH_COPY as C, RESEARCH_ALL_STAGES, RESEARCH_INDEX_DEV_URL, matchesStage, newestFirst, publicResearch, storyLinks, type ResearchIndexResponse, type ResearchStageFilter } from '../../shared/internalResearch';
import { STORY_STAGES } from '../../shared/researchStories';
import MenuButton from '../components/ui/MenuButton';
import { tabTitle } from '../../shared/pageNames';
import { RESEARCH_DRAFTS } from '../apps/researchDrafts';
import PageLoadState from '../components/ui/PageLoadState';

export default function InternalResearchPage() {
  const { state, data, retry } = useFetchJson(RESEARCH_INDEX_DEV_URL, d => d as ResearchIndexResponse);
  // CIV-5769 (Ryan: "should we have a status of each story that I can filter by", picked "yes"): each tile shows its story's
  // stage (STORY_STAGES, each draft's own) and the list filters by it. No story is published yet (RESEARCH_STORIES is empty),
  // and a published story names no index entry to match, so Published waits for the first one.
  const [stage, setStage] = useState<ResearchStageFilter>(RESEARCH_ALL_STAGES);
  const rows = data ? storyLinks(newestFirst(publicResearch(data.rows)), RESEARCH_DRAFTS) : [];
  const shown = rows.filter(r => matchesStage(r, stage));
  useEffect(() => { document.title = tabTitle(C.title); }, []);
  return (
    <DocsPageLayout width="wide">
      <PageTitle>{C.title}</PageTitle>
      <p className={PAGE_LEAD}>{C.lead}</p>
      {state === 'loading' ? <PageLoadState state="loading" what="research" loading={C.loading} onRetry={retry} />
        : data == null ? <PageLoadState state="error" what="research" failed={C.unavailable} onRetry={retry} />
          : (
            <>
              {data.missing.length > 0 && <p className="mt-3 text-sm leading-6 text-[var(--text-muted)]">{C.missing(data.missing.map(s => C.sources[s]).join(' and '))}</p>}
              {rows.length > 0 && <div className="mt-4 flex flex-wrap items-center gap-2">
                <MenuButton label={stage === RESEARCH_ALL_STAGES ? C.allStages : stage} value={stage} onChange={k => setStage(k as ResearchStageFilter)}
                  options={[{ key: RESEARCH_ALL_STAGES, label: C.allStages }, ...STORY_STAGES.map(s => ({ key: s, label: s }))]} />
              </div>}
              {shown.length === 0 && stage !== RESEARCH_ALL_STAGES && <p className={`mt-6 ${PAGE_LEAD}`}>{C.noneAtStage}</p>}
              <div className={`mt-6 grid gap-5 ${RESEARCH_ROW_COLUMNS}`}>
                {shown.map(r => (
                  <ResearchTile key={`${r.source}:${r.path}:${r.title}`} entry={{ href: r.href, kind: r.form ?? r.kind, stage: r.stage, title: r.title, body: r.summary, linkText: r.story ? C.openStory : C.open }} />
                ))}
              </div>
            </>
          )}
    </DocsPageLayout>
  );
}
