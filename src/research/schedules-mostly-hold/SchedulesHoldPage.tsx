import ResearchHeader from '../../components/research/ResearchHeader';
import { SectionTitle } from '../../components/ui/PageTitle';
import DocsPageLayout, { DOCS_PAGE_COLUMN, DOCS_PROSE_WIDTH } from '../../components/ui/DocsPageLayout';
import { STORY_PARAGRAPH } from '../../pages/pageStyles';
import { SCHEDULES_HOLD_STORY } from '../../../shared/researchStories';
import { SCHEDULES_HOLD_TEXT as T } from './copy';

/**
 * CIV-5482: "Schedules mostly hold", a plain text entry (no map or chart). The text is Editorial's final wording, used word
 * for word. Titles are passed as fragments so the header keeps the words as written.
 */
export default function SchedulesHoldPage() {
  return (
    <DocsPageLayout>
      <ResearchHeader
        title={<>{SCHEDULES_HOLD_STORY.heading}</>}
        storyIntro
        intro={<p><strong className="font-bold text-[var(--text-primary)]">{T.lead}</strong> {T.afterLead}</p>}
      />
      <div className={`${DOCS_PAGE_COLUMN} mt-10`}>
        <div className={`mx-auto ${DOCS_PROSE_WIDTH}`}>
          {T.paragraphs.map(p => <p key={p} className={STORY_PARAGRAPH}>{p}</p>)}
          <p className={STORY_PARAGRAPH}><strong className="font-bold text-[var(--text-primary)]">{T.mbtaLead}</strong> {T.mbta}</p>
          <SectionTitle>{<>{T.methodTitle}</>}</SectionTitle>
          <ul className="mt-4 list-disc space-y-2 pl-5 text-base leading-7 text-[var(--text-muted)]">
            {T.method.map(m => <li key={m}>{m}</li>)}
          </ul>
        </div>
      </div>
    </DocsPageLayout>
  );
}
