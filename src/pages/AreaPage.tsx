import { usePageSlug } from '../hooks/usePageSlug';
import { AREA_PATH_PREFIX } from '../../shared/rules/paths';
import { useEffect } from 'react';
import AppLink from '../components/ui/AppLink';
import {
  areaAgencyRowHref,
  AREA_BAR_NOTE,
  AREA_DATA_SCRIPT_ID,
  areaDatesText,
  areaIntroJoiners,
  areaIntroName,
  areaIntroParts,
  areaMapHref,
  areaPageH1,
  areaSubtitleParts,
  resolveAreaSeo,
  type AreaPageData,
} from '../../shared/areaPages';
import { ATLAS_MODE } from '../../shared/config';
import { applySeoToDocument, seoOrigin } from '../lib/seoDom';
import { readEmbeddedJson } from '../lib/embeddedData';
import { UNDERLINED_LINK } from './pageStyles';
import AgencyGroupSection from './AgencyGroupSection';
import DocsPageLayout from '../components/ui/DocsPageLayout';
import ArrowLink from '../components/ui/ArrowLink';
import { PageTitle } from '../components/ui/PageTitle';
import { MissingPage, useEmbeddedPageData } from './pageShell';
import { AREA_PAGE_NOT_FOUND_TITLE, VIEW_ON_MAP } from '../../shared/noticeCopy';
import { agencyArticle } from '../../shared/agencyArticle';
import { areaRegionName } from '../../shared/areaRegions';

/** Read this page's numbers from the JSON the prerender embedded next to the app root, here or in the page's own HTML (`from`). */
function readEmbeddedData(slug: string | undefined, from?: Document): AreaPageData | null {
  const data = readEmbeddedJson<AreaPageData>(AREA_DATA_SCRIPT_ID, from);
  return data && data.area.slug === slug ? data : null;
}

/** Dev server only: no prerendered HTML there, so the page's numbers are built from the area configs. */
const loadDevData = import.meta.env.DEV ? (slug: string | undefined) => import('./areaPageDevData').then(m => m.devAreaPageData(slug)) : undefined;

/** One metro area: its agencies side by side, with the numbers added up from the agency pages. */
export default function AreaPage({ data: dataProp }: { data?: AreaPageData }) {
  const slug = usePageSlug(AREA_PATH_PREFIX);
  const { data, lookedUp } = useEmbeddedPageData(dataProp, slug, readEmbeddedData, loadDevData);

  useEffect(() => {
    if (!data) return;
    applySeoToDocument(document, resolveAreaSeo(data, {
      mode: ATLAS_MODE,
      origin: seoOrigin(),
    }));
  }, [data]);

  if (!data) return <MissingPage lookedUp={lookedUp} title={AREA_PAGE_NOT_FOUND_TITLE} />;

  const subtitle = areaSubtitleParts(data);
  const intro = areaIntroParts(data);
  const joiners = areaIntroJoiners(intro);

  return (
    <DocsPageLayout width="wide">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <PageTitle>{areaPageH1(data)}</PageTitle>
              {subtitle.length > 0 && (
                <p className="mt-1 text-sm text-[var(--text-muted)]">
                  {subtitle.map((part, i) => <span key={part.text}>{i > 0 && ', '}{part.href ? <AppLink className={UNDERLINED_LINK} to={part.href}>{part.text}</AppLink> : part.text}</span>)}
                </p>
              )}
            </div>
            <ArrowLink className="shrink-0 whitespace-nowrap" href={areaMapHref(data)}>{VIEW_ON_MAP}</ArrowLink>
          </div>
          <p className="mt-4 max-w-2xl text-base leading-7 text-[var(--text-muted)]">
            {intro.lead}{joiners.opener}
            {intro.named.map((a, i) => <span key={a.slug}>{agencyArticle(areaIntroName(data, a))}<AppLink className={UNDERLINED_LINK} to={areaAgencyRowHref(a)}>{areaIntroName(data, a)}</AppLink>{joiners.separators[i]}</span>)}
            {joiners.tail}
          </p>
          {data.area.note && <p className="mt-3 max-w-2xl text-sm text-[var(--text-muted)]">{data.area.note}</p>}

          <AgencyGroupSection data={data} barNote={AREA_BAR_NOTE} place={areaRegionName(data.area)} />

          <p className="mt-12 text-sm leading-6 text-[var(--text-dim)]">
            This area is {data.area.officialName}, a {data.area.type === 'CMA' ? 'Statistics Canada census metropolitan area' : 'US Census metropolitan statistical area'}. {areaDatesText(data)}
          </p>
    </DocsPageLayout>
  );
}
