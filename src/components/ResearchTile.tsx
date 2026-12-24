import type { CSSProperties } from 'react';
import AppLink from './ui/AppLink';
import Card from './ui/Card';
import ThemedPicture from './ui/ThemedPicture';
import Tag from './ui/Tag';
import ArrowLink from './ui/ArrowLink';
import { SectionTitle } from './ui/PageTitle';
import type { ResearchEntry } from '../data/research';
import { HOVER_TRANSITION } from '../styles';

const RESEARCH_TILE_PICTURE = 'block aspect-[1200/630] w-full object-cover';
/** About's research row on a computer: three across; also the Compact size's row (FEATURE_CARD_SIZES). */
export const RESEARCH_ROW_COLUMNS = 'sm:grid-cols-3 sm:gap-8';

/**
 * A research tile: its share picture on top, then its kind, title, sentence and link. About's research row shows the
 * newest ones, each tilted a little (`tilt`, straightened on hover); the /research list shows every one straight
 * (CIV-1789, Ryan's pick: "the homepage card look").
 */
/**
 * What a tile shows. CIV-5224 (Ryan, of the research cards: "Then these would rlly be "compact" size cards wouldnt they", "like
 * as they exist today"): this tile is the shared card's Compact size, so About's product cards and the /internal Research
 * list (CIV-5233) show it too; for them the kind tag and the picture (no share picture yet) are optional, and a link to another site opens in a new tab.
 */
/** `stage`: the story's stage on the /internal Research list (CIV-5769, STORY_STAGES), a tag beside its kind. */
export type ResearchTileEntry = Pick<ResearchEntry, 'href' | 'title' | 'body' | 'linkText'> & { kind?: string; stage?: string; picture?: string; pictureExt?: string };

export default function ResearchTile({ entry, tilt }: { entry: ResearchTileEntry; tilt?: number }) {
  const tilted = tilt != null;
  const external = /^https?:/.test(entry.href);
  return (
    <Card
      as={AppLink}
      tone="surface"
      to={entry.href}
      {...(external ? { target: '_blank', rel: 'noreferrer' } : {})}
      className={`group flex w-full flex-col overflow-hidden${tilted ? ' transition-[rotate] [rotate:var(--tilt)] hover:rotate-0 focus-visible:rotate-0' : ` ${HOVER_TRANSITION} hover:border-[var(--accent-border)]`}`}
      style={tilted ? ({ '--tilt': `${tilt}deg` } as CSSProperties) : undefined}
      {...(external ? { target: '_blank', rel: 'noreferrer' } : {})}
    >
      {entry.picture && <ThemedPicture base={entry.picture} ext={entry.pictureExt ?? 'svg'} className={RESEARCH_TILE_PICTURE} />}
      <div className="flex flex-1 flex-col p-5">
        {(entry.kind || entry.stage) && (
          <div className="flex flex-wrap gap-2 self-start">
            {entry.kind && <Tag>{entry.kind}</Tag>}
            {entry.stage && <Tag>{entry.stage}</Tag>}
          </div>
        )}
        <SectionTitle level="item" className={entry.kind || entry.stage ? 'mt-3' : undefined}>{entry.title}</SectionTitle>
        <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">{entry.body}</p>
        {/* Pinned to the bottom so the links line up across the row. */}
        <ArrowLink as="span" tone="inline" size="xs" nudge className="mt-auto self-start pt-4">{entry.linkText}</ArrowLink>
      </div>
    </Card>
  );
}
