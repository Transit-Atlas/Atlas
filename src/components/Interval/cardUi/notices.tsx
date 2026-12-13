import { CARD_NOTICE } from '../../../styles';
import { CORRECTED_DATA_NOTICE, explainerFor, NEW_SCHEDULE_DATA_NOTICE, LEARN_MORE_LABEL } from '../../../../shared/noticeCopy';
import ArrowLink from '../../ui/ArrowLink';
import type { Agency } from '../../../App';
import type { OpenInfoFn } from '../../InfoPanel';

/** Shared inline notice: muted sentence + action link (outdated, corrected, outside filters, …). */
export function CardHelpNotice({
  message,
  onLearnMore,
  actionLabel = LEARN_MORE_LABEL,
  className = '',
}: {
  message: string;
  /** Without it the notice is the sentence alone, no link. */
  onLearnMore?: () => void;
  actionLabel?: string;
  /** Spacing from the caller (mt-1 under a card title). */
  className?: string;
}) {
  return (
    // The link runs on right after the sentence's last word, as text, not in a column beside it (CIV-920).
    <p className={`${CARD_NOTICE} min-w-0 whitespace-normal break-words leading-relaxed ${className}`.trim()}>
      {message}
      {onLearnMore && (
        <>
          {' '}
          <ArrowLink as="button" tone="inline" size="xs" wrap onClick={onLearnMore} className="whitespace-nowrap">
            {actionLabel}
          </ArrowLink>
        </>
      )}
    </p>
  );
}

/** The agency's schedule and feed-check facts the About panel's help topics read (CIV-5214: one copy for every card). */
export const feedCheckInfo = (agency: Agency | undefined) => ({
  lastRefreshedAt: agency?.lastRefreshedAt ?? undefined,
  lastFeedCheckAt: agency?.lastFeedCheckAt ?? undefined,
  expiredFeedCheckCount: agency?.expiredFeedCheckCount,
  expiredFeedCheckSince: agency?.expiredFeedCheckSince ?? undefined,
  websiteUrl: agency?.websiteUrl ?? undefined,
});

/** "New schedule data is being verified.": the agency card and the route card show it the same way. */
export function NewScheduleDataNotice({ agency, onInfoOpen, on }: { agency: Agency; onInfoOpen: OpenInfoFn; on: 'route' | 'agency' }) {
  return (
    <CardHelpNotice
      message={NEW_SCHEDULE_DATA_NOTICE[on]}
      onLearnMore={() => onInfoOpen('about', {
        helpTopic: explainerFor(on === 'route' ? 'N4' : 'N21'),
        agencyName: agency.name,
        ...feedCheckInfo(agency),
      })}
    />
  );
}

/** "We corrected this data.": the agency card and the route card show it the same way, with the note that applies. */
export function CorrectedDataNotice({ agency, overrideNote, onInfoOpen, on }: { agency: Agency; overrideNote: string; onInfoOpen: OpenInfoFn; on: 'route' | 'agency' }) {
  return (
    <CardHelpNotice
      message={CORRECTED_DATA_NOTICE[on]}
      onLearnMore={() => onInfoOpen('about', {
        helpTopic: explainerFor(on === 'route' ? 'N5' : 'N22'),
        agencyName: agency.name,
        overrideNote,
        // CIV-4175: the agency's issue for this correction (one per agency; the first where a config lists several).
        issueUrl: agency.issueUrl ?? agency.issueUrls?.[0],
      })}
    />
  );
}
