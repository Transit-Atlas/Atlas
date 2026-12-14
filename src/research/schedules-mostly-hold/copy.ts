// The "Schedules mostly hold" entry's page text (CIV-5482). Final text from Editorial; used word for word. Its card and heading words are in shared/researchStories.ts.
import { PRODUCT_NAMES } from '../../../shared/pageNames';

/** The page's text, in reading order. */
export const SCHEDULES_HOLD_TEXT = {
  lead: 'Someone who turns up at a stop without checking the time waits less than a minute longer than the schedule promises.',
  afterLead: `Across 12 of the agencies ${PRODUCT_NAMES.live} records, the middle figure was 0.74 minutes, over two weeks from November 29 to December 12, 2026.`,
  paragraphs: [
    'Every schedule implies an average wait. If buses come every 10 minutes, someone who arrives at a random moment waits 5 minutes on average. When buses come in bunches, or a trip doesn’t run, that wait gets longer. Atlas compared the gaps it recorded at each stop with the published timetable for the same days. The difference is the extra wait.',
    'The extra wait ran from 0.44 minutes, at YRT (York Region), Spokane Transit Authority and Kingston Transit, to 1.77 minutes at the MBTA (Greater Boston). Only two agencies went past one extra minute, the MBTA and SFMTA (San Francisco) at 1.02. Durham Region Transit was at 1.00.',
    'Most of the extra wait comes from vehicles arriving unevenly, not from trips that didn’t appear. At the three agencies with the longest extra waits, uneven spacing made up between three-quarters and nine-tenths of it.',
  ],
  mbtaLead: 'MBTA (Greater Boston).',
  mbta: 'Someone turning up without checking the time waited 1.77 minutes past the schedule, the longest of the 12. Uneven spacing accounted for 1.37 minutes of it and trips we didn’t see run for 0.41.',
  methodTitle: 'How we measured it',
  method: [
    'Live’s recordings of vehicle positions, matched trip by trip to the timetable in force each day, for 12 agencies from November 29 to December 12, 2026.',
    'A route’s part of the day counts only with at least 30 recorded gaps.',
    '“Trips we didn’t see run” are scheduled trips Live didn’t record running. That can be a gap in the recording as well as a trip that didn’t run.',
    'Figures are rounded, so parts may not add to the total.',
    'Left out: Grand River Transit (Waterloo Region) and MiWay (Mississauga), which have too few recorded days so far.',
    'Method check: TTC (Toronto) came to 0.67 minutes over these two weeks and 0.72 over the week of December 6 to 12.',
    'These figures say how much longer the wait was, not why.',
  ],
} as const;
