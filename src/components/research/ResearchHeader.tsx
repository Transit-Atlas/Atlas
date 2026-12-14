import type { ReactNode } from 'react';
import { PageTitle } from '../ui/PageTitle';
import { DOCS_PAGE_COLUMN, DOCS_PROSE_WIDTH } from '../ui/DocsPageLayout';
import { titleCase } from '../../../shared/titleCase';
import { STORY_PARAGRAPH_GAP } from '../../pages/pageStyles';

/**
 * The top of a research page: the page's title and its intro, centred over the content, with
 * anything the page adds after the intro (a figure, a link). ResearchMethod is the same page's bottom.
 * CIV-5005: the header takes the shared docs column. A data page's intro spans it, lining up with the content below; a story's
 * (`storyIntro`) is held to the shared reading measure.
 * CIV-5082: every research page that uses it is a draft in Atlas-Editorial for now; knip.json keeps it as an entry.
 */
export default function ResearchHeader({ title, intro, storyIntro = false, children }: {
  title: ReactNode;
  /** The intro paragraphs. */
  intro: ReactNode;
  /** A story: the intro at the reading measure, centred, rather than across the column. */
  storyIntro?: boolean;
  /** After the intro, inside the header. */
  children?: ReactNode;
}) {
  return (
    <header className={`${DOCS_PAGE_COLUMN} text-center`}>
      <PageTitle level="research">{typeof title === 'string' && !/[.?!”]$|^\[/.test(title.trim()) ? titleCase(title) : title}</PageTitle>
      <div className={`mt-6 ${storyIntro ? `mx-auto ${DOCS_PROSE_WIDTH}` : ''} ${STORY_PARAGRAPH_GAP} text-left text-base leading-8 text-[var(--text-muted)] sm:text-lg`}>
        {intro}
      </div>
      {children}
    </header>
  );
}
