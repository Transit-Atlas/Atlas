import * as data from './atlasData';
import { cardLeavesOutStretchBuses, cardPeriodFor, withoutEstimates } from './atlasData/cardLines';
import { branchSharedFor } from './atlasData/branchShared';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { PERIOD_KEYS, type PeriodKey } from '../shared/config';

type CardArgs = Parameters<typeof cardPeriodFor>;

/** What route_frequency has read of the route before its parts of the day are built. */
interface RoutePeriodsInput {
  /** The first trip the answer's service gives; null where the route runs all night. */
  serviceFirst: Parameters<typeof data.periodFigure>[2];
  /** CIV-6970: that trip's stops where it is a short one before the first full-route bus. */
  firstStops: Parameters<typeof data.periodFigure>[5];
  tripStarts: Parameters<typeof data.periodFigure>[4];
  /** CIV-7752: the last trip the answer's service gives. */
  serviceLast: Parameters<typeof data.periodFigure>[6];
  cardContext: CardArgs[2];
  stopName: CardArgs[3];
  /** Atlas-Internal#2084: each direction's own trips in a part of the day with no regular frequency. */
  directionTrips?: (period: PeriodKey) => string | null;
  /** CIV-7530: the last bus people can board at a line's stop, and the ones that leave later from other stops. */
  lastBuses?: CardArgs[4];
  branchSource: Parameters<typeof branchSharedFor>[2];
}

/**
 * route_frequency's figure and card lines for each part of the day, and the lines on their own for the worked-out-times note
 * (CIV-6221). The summary holds these, made by the same functions from the same rows: a hosted call doesn't work them out again.
 */
export async function routePeriods(r: data.RouteRows, { serviceFirst, serviceLast, firstStops, tripStarts, cardContext, stopName, branchSource, directionTrips, lastBuses }: RoutePeriodsInput) {
  const linesByPeriod: Array<{ period: PeriodKey; cardLines: Array<{ lines: Array<{ value: string; estimated?: readonly number[] }> }> }> = [];
  const periods = await Promise.all(PERIOD_KEYS.map(async p => {
    // Atlas-Internal#1581: Overnight's words name the timetable's first trip (service.first) where it starts before the rows' hours.
    // CIV-5171 (#1602): read with the card's direction context, so a meaning quotes the card's own labels, never "Direction 1".
    const figure = p === 'overnight' ? data.periodFigure(r, p, serviceFirst, cardContext, tripStarts, firstStops, serviceLast) : data.periodFigure(r, p, null, cardContext, tripStarts);
    // CIV-4734: the route card's own direction and branch lines beside the grade (cardLinesNote says which measure is which).
    const { cardLines, schedule } = cardPeriodFor(r, p, cardContext, stopName, lastBuses);
    linesByPeriod.push({ period: p, cardLines });
    // CIV-4789: where branches share a stretch, its stops, its combined frequency and each branch's own, with no stop asked for.
    const branchShared = await branchSharedFor(r, p, branchSource, cardContext);
    // CIV-5287: a grade slower than every direction's first card line, with nothing else saying why, names the line it comes from.
    const slower = figure.meaning || figure.warning ? null : data.gradeSlowerThanCardLines(figure.waitMinutes, cardLines);
    // CIV-6878 (Atlas-Internal#2083): a map figure faster than every card line because the lines leave out buses on the shared stretch says
    // so. periodFigure says it where "shown" is slower too; here the list reads the map's figure (Calgary 3: "every 8 min").
    const everyBus = figure.meaning || figure.warning || slower || !cardLeavesOutStretchBuses(r, p, figure.waitMinutes, cardContext) ? null : MCP_ANSWER_NOTES.mapCountsEveryBus(figure.waitMinutes!);
    const meaning = slower ?? everyBus;
    const byDirection = figure.waitMinutes == null && figure.shown !== 'no service' && figure.shown !== MCP_ANSWER_NOTES.stillRunning ? directionTrips?.(p) ?? null : null;
    // CIV-5967 (Ryan): the schedule in plain words first; the map's figure last, for a question about the map.
    return data.periodScheduleFirst({ ...data.periodForAnswer(figure), ...(meaning ? { meaning } : {}), ...(byDirection ? { tripsByDirection: byDirection } : {}) }, schedule, { ...(cardLines.length ? { cardLines: withoutEstimates(cardLines) } : {}), ...(branchShared.length ? { branchShared } : {}) });
  }));
  return { periods, linesByPeriod };
}
