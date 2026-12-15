/**
 * network_history (CIV-3206), moved out of tools.ts to keep it under the 800-line limit: the agency-wide History view,
 * year by year, by History's own frequency limit.
 */
import { periodWithHours } from '../shared/config';
import { inputError } from '../shared/mcpInputError';
import * as data from './atlasData';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { gradeFigure, needPeriod, needPublicAgency, validThrough, type Args } from './toolHelpers';

export const historyHandlers: Record<string, (args: Args) => unknown | Promise<unknown>> = {
  // CIV-3206: the agency-wide History view, year by year, by History's own frequency limit.
  network_history: async ({ agency: q, period: p, every: n, day: d }) => {
    const a = await needPublicAgency(q);
    const key = needPeriod(p);
    const dayType = data.parseDay(d);
    const minutes = Number(n);
    if (!Number.isFinite(minutes) || minutes <= 0) throw inputError('Give every as minutes, such as 10.');
    const net = await data.historyNetwork(a.slug);
    // A release built before network_history has the routes' History but no network file: say so, not "no data".
    if (!net) return { agency: a.name, history: null, note: await data.hasHistory(a.slug) ? MCP_ANSWER_NOTES.networkNotPublished : MCP_ANSWER_NOTES.noHistory };
    const years = data.networkYears(net, dayType, key, minutes);
    if (years.every(y => 'figures' in y)) return { agency: a.name, day: dayType, history: null, yearsWithHistory: net.years, note: MCP_ANSWER_NOTES.noNetworkDayFigures(dayType) };
    return {
      agency: a.name, day: dayType, period: periodWithHours(key), every: minutes,
      figureNote: MCP_ANSWER_NOTES.networkHistoryFigure(gradeFigure("Each route's figure is", 'routes_at_frequency')),
      yearsWithHistory: net.years, years,
      note: MCP_ANSWER_NOTES.networkHistory,
      scheduleValidThrough: validThrough(a), source: "Atlas's History data.",
    };
  },
};
