import type { ReactNode } from 'react';
import PageShell from './PageShell';
import { PageTitle } from './PageTitle';
import { titleCase } from '../../../shared/titleCase';

/** A whole page that says "nothing here" (no such agency, no such region, no such address) with one way out. */
export default function EmptyPage({ title, body, block, action, footer = true, maxWidth, above }: {
  title: ReactNode;
  /** Text, or text with inline parts (a command in `code`). Left out when the title says it all. */
  body?: ReactNode;
  /** CIV-6163: a block under the title instead of a text body (a page's failed load, PageLoadState). */
  block?: ReactNode;
  /** Usually an ArrowLink. Left out when there is nowhere to send people. */
  action?: ReactNode;
  footer?: boolean;
  /** The page column's width, for a page whose loaded state is wider than the default. */
  maxWidth?: string;
  /** A line above the title (a back link). */
  above?: ReactNode;
}) {
  // CIV-5347 froze the not-found pages' HTML, so the shell's skip link (CIV-6113) is left out here; this stub's
  // one action link is the next Tab after the header.
  return (
    <PageShell variant="wide" footer={footer} skipLink={false} maxWidth={maxWidth}>
      {above && <div className="mt-24">{above}</div>}
      {/* A page title, in title case (VISUAL.md): these are fixed words, never an agency's own name. */}
      <PageTitle className={above ? 'mt-2' : 'mt-24'}>{typeof title === 'string' ? titleCase(title) : title}</PageTitle>
      {body != null && <p className="mt-4 max-w-2xl text-base leading-7 text-[var(--text-muted)]">{body}</p>}
      {block}
      {action && <div className="mt-6">{action}</div>}
    </PageShell>
  );
}
