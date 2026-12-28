import { usePageSlug } from '../hooks/usePageSlug';
import { REGION_PATH_PREFIX } from '../../shared/rules/paths';
import { useEffect } from 'react';
import AppLink from '../components/ui/AppLink';
import { areaAgencyRowHref, areaDatesText, areaIntroJoiners } from '../../shared/areaPages';
import {
  REGION_DATA_SCRIPT_ID,
  regionBarNote,
  regionAreasSentenceParts,
  regionIntroParts,
  regionMapHref,
  regionPageH1,
  resolveRegionSeo,
  type RegionPageData,
} from '../../shared/regionPages';
import { ATLAS_MODE } from '../../shared/config';
import { areaPagePath } from '../../shared/pagePaths';
import { applySeoToDocument, seoOrigin } from '../lib/seoDom';
import { readEmbeddedJson } from '../lib/embeddedData';
import { UNDERLINED_LINK } from './pageStyles';
import AgencyGroupSection from './AgencyGroupSection';
import DocsPageLayout from '../components/ui/DocsPageLayout';
import ArrowLink from '../components/ui/ArrowLink';
import { PageTitle } from '../components/ui/PageTitle';
import { MissingPage, useEmbeddedPageData } from './pageShell';
import { REGION_PAGE_NOT_FOUND_TITLE, VIEW_ON_MAP } from '../../shared/noticeCopy';
import { agencyArticle } from '../../shared/agencyArticle';

/** Read this page's numbers from the JSON the prerender embedded next to the app root, here or in the page's own HTML (`from`). */
function readEmbeddedData(slug: string | undefined, from?: Document): RegionPageData | null {
  const data = readEmbeddedJson<RegionPageData>(REGION_DATA_SCRIPT_ID, from);
  return data && data.region.slug === slug ? data : null;
}

/** Dev server only: no prerendered HTML there, so the page's numbers are built from the summaries. */
const loadDevData = import.meta.env.DEV ? (slug: string | undefined) => import('./regionPageDevData').then(m => m.devRegionPageData(slug)) : undefined;

/** One state or province (CIV-976): its agencies side by side, laid out as an area page. */
export default function RegionPage({ data: dataProp }: { data?: RegionPageData }) {
  const slug = usePageSlug(REGION_PATH_PREFIX);
  const { data, lookedUp } = useEmbeddedPageData(dataProp, slug, readEmbeddedData, loadDevData);

  useEffect(() => {
    if (!data) return;
    applySeoToDocument(document, resolveRegionSeo(data, { mode: ATLAS_MODE, origin: seoOrigin() }));
  }, [data]);

  if (!data) return <MissingPage lookedUp={lookedUp} title={REGION_PAGE_NOT_FOUND_TITLE} />;

  const intro = regionIntroParts(data);
  const joiners = areaIntroJoiners(intro);
  const areas = regionAreasSentenceParts(data);
  const mapHref = regionMapHref(data);

  return (
    <DocsPageLayout width="wide">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <PageTitle>{regionPageH1(data)}</PageTitle>
            </div>
            <ArrowLink className="shrink-0 whitespace-nowrap" href={mapHref}>{VIEW_ON_MAP}</ArrowLink>
          </div>
          <p className="mt-4 max-w-2xl text-base leading-7 text-[var(--text-muted)]">
            {intro.lead}{joiners.opener}
            {intro.named.map((a, i) => <span key={a.slug}>{agencyArticle(a.title)}<AppLink className={UNDERLINED_LINK} to={areaAgencyRowHref(a)}>{a.title}</AppLink>{joiners.separators[i]}</span>)}
            {joiners.tail}
            {areas && <>{' '}{areas.lead}{areas.named.map((a, i) => <span key={a.slug}><AppLink className={UNDERLINED_LINK} to={areaPagePath(a.slug)}>{a.name}</AppLink>{areas.separators[i]}</span>)}{areas.tail}</>}
          </p>

          <AgencyGroupSection data={data} barNote={regionBarNote(data)} place={data.region.name} />

          <p className="mt-12 text-sm leading-6 text-[var(--text-dim)]">{areaDatesText(data)}</p>
    </DocsPageLayout>
  );
}
