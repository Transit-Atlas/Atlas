import type { CSSProperties } from 'react';
import AppLink from './ui/AppLink';
import Card from './ui/Card';
import ThemedPicture from './ui/ThemedPicture';
import Tag from './ui/Tag';
import ArrowLink from './ui/ArrowLink';
import { SectionTitle } from './ui/PageTitle';
import type { ResearchEntry } from '../data/research';
import { HOVER_TRANSITION } from '../styles';

/**
 * A research tile: its share picture on top, then its kind, title, sentence and link. About's research row shows the
 * newest ones, each tilted a little (`tilt`, straightened on hover); the /research list shows every one straight
 * (CIV-1789, Ryan's pick: "the homepage card look").
 */
/** About's research row on a computer: three across; the /internal Research list uses it too (CIV-5233). */
export const RESEARCH_ROW_COLUMNS = 'sm:grid-cols-3 sm:gap-8';

/**
 * What a tile shows. CIV-5233 (Ryan: "should this be in the same card design as the research cards on the homepage"): the
 * /internal Research list shows this tile too, for write-ups with no share picture yet; a link to another site (GitHub)
 * opens in a new tab.
 */
export type ResearchTileEntry = Pick<ResearchEntry, 'href' | 'title' | 'body' | 'linkText'> & { kind: string; picture?: string; pictureExt?: string };

export default function ResearchTile({ entry, tilt }: { entry: ResearchTileEntry; tilt?: number }) {
  const external = /^https?:/.test(entry.href);
  const tilted = tilt != null;
  return (
    <Card
      as={AppLink}
      tone="surface"
      to={entry.href}
      {...(external ? { target: '_blank', rel: 'noreferrer' } : {})}
      className={`group flex w-full flex-col overflow-hidden${tilted ? ' transition-[rotate] [rotate:var(--tilt)] hover:rotate-0 focus-visible:rotate-0' : ` ${HOVER_TRANSITION} hover:border-[var(--accent-border)]`}`}
      style={tilted ? ({ '--tilt': `${tilt}deg` } as CSSProperties) : undefined}
    >
      {entry.picture && <ThemedPicture base={entry.picture} ext={entry.pictureExt ?? 'svg'} className="block aspect-[1200/630] w-full object-cover" />}
      <div className="flex flex-1 flex-col p-5">
        <Tag className="self-start">{entry.kind}</Tag>
        <SectionTitle level="item" className="mt-3">{entry.title}</SectionTitle>
        <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">{entry.body}</p>
        {/* Pinned to the bottom so the links line up across the row. */}
        <ArrowLink as="span" tone="inline" size="xs" nudge className="mt-auto self-start pt-4">{entry.linkText}</ArrowLink>
      </div>
    </Card>
  );
}
