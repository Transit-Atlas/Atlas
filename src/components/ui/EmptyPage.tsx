import type { ReactNode } from 'react';
import PageShell from './PageShell';
import { PageTitle } from './PageTitle';
import { titleCase } from '../../../shared/titleCase';
import { PAGE_TITLE_LEAD } from '../../pages/pageStyles';

/** A whole page that says "nothing here" (no such agency, no such region, no such address) with one way out. */
export default function EmptyPage({ title, body, action, footer = true, maxWidth, above }: {
  title: ReactNode;
  /** Text, or text with inline parts (a command in `code`). Left out when the title says it all. */
  body?: ReactNode;
  /** Usually an ArrowLink. Left out when there is nowhere to send people. */
  action?: ReactNode;
  footer?: boolean;
  /** The page column's width, for a page whose loaded state is wider than the default. */
  maxWidth?: string;
  /** A line above the title (a back link). */
  above?: ReactNode;
}) {
  return (
    <PageShell variant="wide" footer={footer} maxWidth={maxWidth}>
      {above && <div className="mt-24">{above}</div>}
      {/* A page title, in title case (VISUAL.md): these are fixed words, never an agency's own name. */}
      <PageTitle className={above ? 'mt-2' : 'mt-24'}>{typeof title === 'string' ? titleCase(title) : title}</PageTitle>
      {body != null && <p className={PAGE_TITLE_LEAD}>{body}</p>}
      {action && <div className="mt-6">{action}</div>}
    </PageShell>
  );
}
