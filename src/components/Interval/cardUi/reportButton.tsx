import React from 'react';
import { createPortal } from 'react-dom';
import { CARD_LAYER_ATTR } from '../../../utils/cardLayer';
import { Flag } from 'lucide-react';
import { CARD_NOTICE, FLOATING_CARD, HOVER_TRANSITION, SIDEBAR_PANEL_WIDTH } from '../../../styles';
import { openAtlasProblemEmail } from '../../../utils/reportIssue';
import { trackEvent } from '../../../lib/analytics';
import { FEATURES } from '../../../../shared/config';
import { PHONE_MEDIA_QUERY } from '../../../hooks/useMediaQuery';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { useDialogFocus } from '../../../hooks/useDialogFocus';
import Pill from '../../ui/Pill';
import { PanelCloseButton } from '../../ui/PanelHeader';
import { CLOSE_PLACES, closeLabel, REPORT_A_PROBLEM, reportFormHint, REPORT_NEEDS_FREQUENCY_DETAIL, REPORT_NEEDS_REASON, CHANGE_LABEL, REPORT_MAP_SPOT_QUESTION, REPORT_CATEGORY_QUESTION, REPORT_DETAILS_REQUIRED, REPORT_DETAILS_OPTIONAL, REPORT_DETAILS_PLACEHOLDER } from '../../../../shared/noticeCopy';
import { CARD_CALLOUT, CARD_CALLOUT_SURFACE, CARD_CHOICE_TEXT, CARD_FIELD_LABEL, CARD_HEADER_BLOCK, CARD_TITLE } from './cardStyles';

/**
 * The report form's reasons, one name each. Cards hide reasons (excludeReasons) and pre-check one (FlaggableValue) by
 * these names, so a typo is a type error instead of a reason that silently never matches.
 */
export const REPORT_REASON = {
  missing: 'Route or agency is missing',
  combined: 'Route or branch is incorrectly combined',
  name: 'Route name, number, destination or direction is wrong',
  frequency: 'Frequency is wrong',
  schedule: 'Schedule, day or time-period service is wrong',
  line: 'Route line is missing or follows the wrong path',
  stop: 'Stop is missing, misplaced or assigned incorrectly',
  filter: 'Filter, search or route selection is wrong',
  live: 'Live vehicle information is missing or wrong',
  stale: 'Route data is out of date',
} as const;
export type ReportReason = (typeof REPORT_REASON)[keyof typeof REPORT_REASON];

const REPORT_REASONS: readonly ReportReason[] = Object.values(REPORT_REASON);

const FREQUENCY_REASONS = [
  'Too frequent',
  'Not frequent enough',
  'Assigned to the wrong branch or line',
  'Shown in the wrong time period',
  'Does not match the current schedule',
] as const;

const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  [REPORT_REASON.missing]: 'The route or agency is missing',
  [REPORT_REASON.combined]: 'The route or branch is combined incorrectly',
  [REPORT_REASON.name]: 'The route name, number, destination or direction is wrong',
  [REPORT_REASON.frequency]: 'The frequency is wrong',
  [REPORT_REASON.schedule]: 'The schedule, day or time-period service is wrong',
  [REPORT_REASON.line]: 'The route line is missing or follows the wrong path',
  [REPORT_REASON.stop]: 'The stop is missing, misplaced or assigned incorrectly',
  [REPORT_REASON.filter]: 'The map, filter, search or route selection is wrong',
  [REPORT_REASON.live]: 'The live vehicle information is missing or wrong',
  [REPORT_REASON.stale]: 'The route data is out of date',
};

const FREQUENCY_REASON_LABELS: Record<string, string> = {
  'Too frequent': 'The route is too frequent',
  'Not frequent enough': 'The route is not frequent enough',
  'Assigned to the wrong branch or line': 'The frequency is assigned to the wrong branch or line',
  'Shown in the wrong time period': 'The frequency is shown in the wrong time period',
  'Does not match the current schedule': 'The frequency does not match the current schedule',
};

const REPORT_CATEGORIES = [
  {
    key: 'route',
    label: 'This route',
    description: 'Name, branch, line, frequency or schedule',
    reasons: [
      REPORT_REASON.missing,
      REPORT_REASON.combined,
      REPORT_REASON.name,
      REPORT_REASON.frequency,
      REPORT_REASON.schedule,
      REPORT_REASON.line,
      REPORT_REASON.stale,
    ],
  },
  {
    key: 'stop',
    label: 'Stop',
    description: 'Missing, misplaced or assigned incorrectly',
    reasons: [REPORT_REASON.stop],
  },
  {
    key: 'filter',
    label: 'Finding routes',
    description: 'Search, filters or what the map shows',
    reasons: [REPORT_REASON.filter],
  },
  {
    key: 'live',
    label: 'Live vehicle',
    description: 'Missing or incorrect live information',
    reasons: [REPORT_REASON.live],
  },
] as const;

/**
 * The map's right-click "Report a problem" (CIV-4660, Ryan picked "use the form instead"): one set of choices about
 * what's on the map at that spot, so the form opens straight on them.
 */
const MAP_SPOT_CATEGORIES = [
  {
    key: 'spot',
    label: 'This spot',
    description: 'Routes, lines or stops shown here',
    reasons: [
      REPORT_REASON.missing,
      REPORT_REASON.line,
      REPORT_REASON.stop,
      REPORT_REASON.filter,
      REPORT_REASON.stale,
    ],
  },
] as const;

type ReportCategoryKey = (typeof REPORT_CATEGORIES)[number]['key'] | (typeof MAP_SPOT_CATEGORIES)[number]['key'];

/** A spot on screen (viewport pixels) the map's report form opens beside. */
export interface ReportSpot { x: number; y: number }

export interface CardReportButtonHandle {
  /** Opens the report dialog with the given reason pre-checked after report mode is active. */
  openWithReason: (reason: ReportReason) => void;
}

export const REPORT_MODE_EVENT = 'atlas-report-mode';

/**
 * A card's flag button and its report form. Given a `spot` (the map's right-click menu, CIV-4660), the same form opens
 * at once beside that spot with the map-spot choices, with no flag button, and calls onClose when it closes.
 */
export const CardReportButton = React.forwardRef<CardReportButtonHandle, { title: string; details: string; showLiveReason?: boolean; excludeReasons?: readonly ReportReason[]; spot?: ReportSpot; onClose?: () => void }>(
  function CardReportButton({ title, details, showLiveReason = false, excludeReasons = [], spot, onClose }, ref) {
  const categories: readonly { key: ReportCategoryKey; label: string; description: string; reasons: readonly ReportReason[] }[] = spot ? MAP_SPOT_CATEGORIES : REPORT_CATEGORIES;
  const reportReasons = REPORT_REASONS.filter(reason => {
    if (reason === REPORT_REASON.live) return showLiveReason;
    return !excludeReasons.includes(reason);
  });
  const [isOpen, setIsOpen] = React.useState(false);
  const dialogTitleId = React.useId();
  const [selectedReasons, setSelectedReasons] = React.useState<string[]>([]);
  const [frequencyReasons, setFrequencyReasons] = React.useState<string[]>([]);
  const [description, setDescription] = React.useState('');
  const [validationError, setValidationError] = React.useState('');
  const [selectedCategory, setSelectedCategory] = React.useState<ReportCategoryKey | null>(null);
  const reportButtonRef = React.useRef<HTMLButtonElement>(null);
  const formRef = React.useRef<HTMLFormElement>(null);
  // CIV-6113: like the other dialogs, focus moves in, stays inside and returns on close.
  useDialogFocus(formRef, isOpen);
  const [reportCardPosition, setReportCardPosition] = React.useState<{ top: number; left: number; width: number } | null>(null);

  const updateReportCardPosition = React.useCallback(() => {
    if (typeof window === 'undefined') return;
    const edge = 16;
    if (spot) {
      // Beside the spot, kept on screen; the form's own width class sizes it.
      const form = formRef.current?.getBoundingClientRect();
      const width = form?.width ?? 320;
      const height = form?.height ?? 120;
      const left = spot.x + 12 + width <= window.innerWidth - edge ? spot.x + 12 : Math.max(edge, spot.x - width - 12);
      const top = Math.max(edge, Math.min(spot.y, window.innerHeight - edge - height));
      setReportCardPosition({ top, left, width });
      return;
    }
    const button = reportButtonRef.current;
    if (!button) return;
    const anchor = button.closest<HTMLElement>('[data-report-anchor]') ?? button;
    const rect = anchor.getBoundingClientRect();
    const fullWidth = window.innerWidth - edge * 2;
    const isPhone = window.matchMedia?.(PHONE_MEDIA_QUERY).matches ?? false;
    // On phones the anchor is often a narrow or collapsed bottom-sheet strip, so the form takes the full
    // screen width there instead of the anchor's (#1583: it shrank to ~150px and the button label clipped).
    const cardWidth = isPhone ? fullWidth : Math.min(rect.width, fullWidth);
    // Clamp against the form's actual rendered height, not a flat guess -- checking "Frequency is
    // wrong" (or any other content growth) can add 100s of px after the dialog first opens, and a
    // fixed offset let the submit button end up clipped below the viewport with no way to scroll to it.
    const formHeight = formRef.current?.getBoundingClientRect().height ?? 120;
    const top = Math.max(edge, Math.min(rect.top, window.innerHeight - edge - formHeight));
    if (isPhone) {
      setReportCardPosition({ top, left: edge, width: cardWidth });
      return;
    }
    const rightPosition = rect.right + 12;
    const left = rightPosition + cardWidth <= window.innerWidth - edge
      ? rightPosition
      : Math.max(edge, rect.left - cardWidth - 12);
    setReportCardPosition({ top, left, width: cardWidth });
  }, [spot]);

  const openReport = (source: string = 'card') => {
    trackEvent('report_issue_opened', { source });
    setIsOpen(true);
    if (availableCategories.length === 1) setSelectedCategory(availableCategories[0].key);
    requestAnimationFrame(updateReportCardPosition);
    // A map spot has no card numbers to click, so it doesn't turn on the cards' flag mode.
    if (!spot) window.dispatchEvent(new CustomEvent(REPORT_MODE_EVENT, { detail: { reportRef: ref, active: true } }));
  };

  // The map's form opens as soon as it mounts (the right-click menu item was the button).
  React.useEffect(() => {
    if (spot) openReport('map_context_menu');
    // CIV-5033: once, on mount; openReport is made anew each render, so listing it would reopen the form after every close.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    if (!isOpen) return;
    updateReportCardPosition();
    window.addEventListener('resize', updateReportCardPosition);
    window.addEventListener('scroll', updateReportCardPosition, true);
    return () => {
      window.removeEventListener('resize', updateReportCardPosition);
      window.removeEventListener('scroll', updateReportCardPosition, true);
    };
  }, [isOpen, updateReportCardPosition]);

  // Re-clamp whenever the dialog's own content changes height (e.g. checking "Frequency is
  // wrong" reveals 5 more checkboxes) -- the effect above only reacts to isOpen/resize/scroll.
  React.useEffect(() => {
    if (!isOpen || typeof ResizeObserver === 'undefined') return;
    const form = formRef.current;
    if (!form) return;
    const observer = new ResizeObserver(() => updateReportCardPosition());
    observer.observe(form);
    return () => observer.disconnect();
  }, [isOpen, updateReportCardPosition]);

  // CIV-5033: rebuilt every render (it was already: its old list held a fresh array), so it always opens with the current reasons and form.
  React.useImperativeHandle(ref, () => ({
    openWithReason: (reason: ReportReason) => {
      const category = categories.find(item => item.reasons.includes(reason as never));
      setSelectedCategory(category?.key ?? null);
      if (reportReasons.includes(reason)) {
        setSelectedReasons(current => current.includes(reason) ? current : [...current, reason]);
      }
      openReport('card_value_flag');
    },
  }));

  const reset = () => {
    setIsOpen(false);
    if (!spot) window.dispatchEvent(new CustomEvent(REPORT_MODE_EVENT, { detail: { reportRef: ref, active: false } }));
    setSelectedReasons([]);
    setFrequencyReasons([]);
    setDescription('');
    setValidationError('');
    setReportCardPosition(null);
    setSelectedCategory(null);
    onClose?.();
  };

  // CIV-6113: Escape closes the form the same way its close button does.
  useEscapeKey(reset, isOpen);

  const toggleReason = (reason: string, setter: React.Dispatch<React.SetStateAction<string[]>>) => {
    setter(current => current.includes(reason) ? current.filter(item => item !== reason) : [...current, reason]);
  };

  const hasFrequencyReason = selectedReasons.includes(REPORT_REASON.frequency);
  const availableCategories = categories.filter(category =>
    category.reasons.some(reason => reportReasons.includes(reason)),
  );
  const selectedCategoryDetails = selectedCategory
    ? categories.find(category => category.key === selectedCategory)
    : undefined;
  const selectedCategoryReasons = selectedCategoryDetails?.reasons.filter(reason =>
    reportReasons.includes(reason),
  ) ?? [];
  const selectedCategoryQuestion = selectedCategory === 'spot'
    ? REPORT_MAP_SPOT_QUESTION
    : selectedCategory === 'route' || selectedCategory === 'stop' || selectedCategory === 'filter'
      ? REPORT_CATEGORY_QUESTION[selectedCategory]
      : REPORT_CATEGORY_QUESTION.live;
  // A subject with one choice says the same thing twice (the question, then the one checkbox), so it shows that
  // choice as one line instead and goes straight to the details box. The box is required unless that one choice is
  // already checked, as clicking a card value pre-checks it. Frequency stays a checkbox even alone, because its
  // details choices hang off it.
  const singleReason = selectedCategoryReasons.length === 1 && selectedCategoryReasons[0] !== REPORT_REASON.frequency
    ? selectedCategoryReasons[0]
    : undefined;
  // A single-choice subject sends only its one choice, so a reason checked under an earlier subject (before
  // Change) does not follow through.
  const effectiveReasons = singleReason ? [singleReason] : selectedReasons;
  const detailsRequired = (singleReason !== undefined && !selectedReasons.includes(singleReason)) || selectedReasons.length === 0;

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (hasFrequencyReason && frequencyReasons.length === 0) {
      setValidationError(REPORT_NEEDS_FREQUENCY_DETAIL);
      return;
    }
    if (((singleReason !== undefined && !selectedReasons.includes(singleReason)) || effectiveReasons.length === 0) && !description.trim()) {
      setValidationError(REPORT_NEEDS_REASON);
      return;
    }
    openAtlasProblemEmail(title, details, {
      reasons: effectiveReasons,
      frequencyReasons: hasFrequencyReason ? frequencyReasons : [],
      description,
    });
    reset();
  };

  // Level with the heading's first line (items-start on its row) and quiet, unlike the bold it replaces.
  const changeSubjectButton = !spot && <button
    type="button"
    onClick={() => { setValidationError(''); setSelectedCategory(null); }}
    className={`shrink-0 text-xs font-normal text-[var(--text-dim)] hover:text-[var(--accent)] hover:underline leading-snug ${HOVER_TRANSITION}`}
  >
    {CHANGE_LABEL}
  </button>;

  return (
    <>
      {!spot && <button
        type="button"
        ref={reportButtonRef}
        onClick={() => openReport()}
        aria-label={`${REPORT_A_PROBLEM} with this card`}
        title={`${REPORT_A_PROBLEM} with this card`}
        className={`shrink-0 p-1 text-[var(--text-dim)] hover:text-[var(--accent)] ${HOVER_TRANSITION}`}
      >
        <Flag className="w-3.5 h-3.5" />
      </button>}

      {isOpen && createPortal(
        <div
          {...{ [CARD_LAYER_ATTR]: '' }}
          className="fixed inset-0 z-[1600] pointer-events-none"
          onMouseDown={event => { if (event.target === event.currentTarget) reset(); }}
        >
          <form
            ref={formRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby={dialogTitleId}
            onSubmit={submit}
            onMouseDown={event => event.stopPropagation()}
            className={`pointer-events-auto absolute ${SIDEBAR_PANEL_WIDTH} max-h-[calc(100vh-2rem)] overflow-y-auto overscroll-contain ${FLOATING_CARD}`}
            style={{
              top: reportCardPosition?.top ?? 16,
              left: reportCardPosition?.left ?? 16,
              ...(reportCardPosition ? { width: `${reportCardPosition.width}px` } : {}),
            }}
          >
            <div className={CARD_HEADER_BLOCK}>
              <div className="flex items-center justify-between">
                <h2 id={dialogTitleId} className={CARD_TITLE}>{REPORT_A_PROBLEM}</h2>
                <PanelCloseButton onClick={reset} label={closeLabel(CLOSE_PLACES.reportForm)} className="shrink-0 -mr-1.5 -my-1" />
              </div>
              <p className={`${CARD_NOTICE} mt-0.5`}>{reportFormHint(!spot && FEATURES.cardClickToFlag)}</p>
            </div>

            <div className="px-4 py-3 space-y-2">
              {!selectedCategory ? (
                <fieldset>
                  <legend className={`${CARD_FIELD_LABEL} mb-2`}>I have an issue with a…</legend>
                  <div className="space-y-2">
                    {availableCategories.map(category => (
                      <button
                        key={category.key}
                        type="button"
                        onClick={() => { setValidationError(''); setSelectedCategory(category.key); }}
                        className={`w-full ${CARD_CALLOUT} text-left hover:bg-[var(--bg-btn-hover)] ${HOVER_TRANSITION}`}
                      >
                        <span className={`block ${CARD_CHOICE_TEXT}`}>{category.label}</span>
                        <span className={`block mt-0.5 ${CARD_NOTICE}`}>{category.description}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
              ) : singleReason ? (
                <div className="flex items-start justify-between gap-3">
                  <p className={`flex-1 min-w-0 ${CARD_CHOICE_TEXT}`}>{REPORT_REASON_LABELS[singleReason] ?? singleReason}</p>
                  {changeSubjectButton}
                </div>
              ) : (
                <fieldset>
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <legend className={`flex-1 min-w-0 ${CARD_FIELD_LABEL}`}>{selectedCategoryQuestion}</legend>
                    {changeSubjectButton}
                  </div>
                  <div className="space-y-1.5">
                    {selectedCategoryReasons.map(reason => (
                      <label key={reason} className="flex items-start gap-1.5 px-1.5 py-0.5 rounded-lg hover:bg-[var(--bg-btn-hover)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedReasons.includes(reason)}
                          onChange={() => {
                            setValidationError('');
                            if (reason === REPORT_REASON.frequency && hasFrequencyReason) setFrequencyReasons([]);
                            toggleReason(reason, setSelectedReasons);
                          }}
                          className="mt-0.5 accent-[var(--accent)]"
                        />
                        <span className={CARD_CHOICE_TEXT}>{REPORT_REASON_LABELS[reason] ?? reason}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}

              {selectedCategory && hasFrequencyReason && (
                <fieldset className={`space-y-1.5 ${CARD_CALLOUT_SURFACE} p-3`}>
                  <legend className={`px-1 ${CARD_FIELD_LABEL}`}>Frequency details</legend>
                  {FREQUENCY_REASONS.map(reason => (
                    <label key={reason} className="flex items-start gap-2 px-1.5 py-0.5 rounded-lg hover:bg-[var(--bg-btn-hover)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={frequencyReasons.includes(reason)}
                        onChange={() => { setValidationError(''); toggleReason(reason, setFrequencyReasons); }}
                        className="mt-0.5 accent-[var(--accent)]"
                      />
                      <span className={CARD_CHOICE_TEXT}>{FREQUENCY_REASON_LABELS[reason] ?? reason}</span>
                    </label>
                  ))}
                </fieldset>
              )}

              {selectedCategory && <label className="block">
                <span className={CARD_FIELD_LABEL}>Additional details <span className={`font-normal ${detailsRequired ? 'text-[var(--accent)]' : 'text-[var(--text-dim)]'}`}>{detailsRequired ? REPORT_DETAILS_REQUIRED : REPORT_DETAILS_OPTIONAL}</span></span>
                <textarea
                  value={description}
                  onChange={event => { setDescription(event.target.value); setValidationError(''); }}
                  rows={4}
                  aria-required={detailsRequired}
                  placeholder={REPORT_DETAILS_PLACEHOLDER}
                  className={`mt-1.5 w-full resize-y rounded-xl bg-[var(--bg-app)] border border-[var(--border-primary)] px-3 py-2 ${CARD_CHOICE_TEXT} placeholder:text-[var(--text-dim)] focus:outline-none focus:border-[var(--accent)]`}
                />
              </label>}
              {validationError && <p className="text-xs font-normal text-[var(--status-negative-text)]" role="alert">{validationError}</p>}
            </div>

            <div className="sticky bottom-0 flex justify-end gap-2 px-4 py-3 bg-[var(--bg-panel)] border-t border-[var(--border-primary)]">
              {selectedCategory && <Pill submit selected className="!h-8 !px-3 !py-0 !rounded-lg !font-black hover:opacity-90">{import.meta.env.DEV ? 'Open GitHub report' : 'Open email draft'}</Pill>}
            </div>
          </form>
        </div>,
        document.body
      )}
    </>
  );
});
