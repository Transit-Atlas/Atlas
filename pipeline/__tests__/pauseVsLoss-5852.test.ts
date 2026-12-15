import { describe, expect, it } from 'vitest';
import type { GtfsCalendar, GtfsCalendarDate } from '../../types/gtfs.js';
import { classifyPauseVsLoss, pauseLossServices } from '../seasonalPause.js';

// CIV-5852: synthetic calendar fixtures in the CIV-5844/5846 shape (Blacksburg, CATA): a calendar row with no
// start date, end date or weekdays, service only from calendar_dates additions, and a restart weeks later.
const datesOnly = (service_id: string): GtfsCalendar => ({
  service_id, monday: '0', tuesday: '0', wednesday: '0', thursday: '0', friday: '0', saturday: '0', sunday: '0',
  start_date: '', end_date: '',
});
const weekdayCal = (service_id: string, start_date: string, end_date: string): GtfsCalendar => ({
  service_id, monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0',
  start_date, end_date,
});
const added = (service_id: string, date: string): GtfsCalendarDate => ({ service_id, date, exception_type: '1' });

describe('classifyPauseVsLoss (CIV-5852)', () => {
  it('reads a pause: dates-only calendar, additions-only service, restart in the feed', () => {
    const services = pauseLossServices({
      calendar: [datesOnly('break')],
      calendarDates: [added('break', '20261201'), added('break', '20261230'), added('break', '20270111')],
      serviceIds: ['break'],
    });
    const out = classifyPauseVsLoss({ services, restartDate: '20270111', hasLaterService: true });
    expect(out).toEqual({ kind: 'pause', restartDate: '20270111', note: 'pause until 20270111' });
  });

  it('reads a pause when the service has no calendar row at all, only calendar_dates', () => {
    const services = pauseLossServices({
      calendar: [],
      calendarDates: [added('hol', '20270111')],
      serviceIds: ['hol'],
    });
    expect(classifyPauseVsLoss({ services, restartDate: '20270111', hasLaterService: true }).kind).toBe('pause');
  });

  it('never reads a pause with no restart anywhere (the guard), whatever the calendar shape', () => {
    const services = pauseLossServices({
      calendar: [datesOnly('break')],
      calendarDates: [added('break', '20261230')],
      serviceIds: ['break'],
    });
    expect(classifyPauseVsLoss({ services, restartDate: null, hasLaterService: true })).toEqual({ kind: 'escalate', restartDate: null, note: null });
    expect(classifyPauseVsLoss({ services, restartDate: null, hasLaterService: false }).kind).not.toBe('pause');
    expect(classifyPauseVsLoss({ services, restartDate: '2027-01-11', hasLaterService: true }).kind).not.toBe('pause');
  });

  it('reads a loss: no restart and no service in any later feed period', () => {
    const services = pauseLossServices({
      calendar: [weekdayCal('wk', '20260101', '20260630')],
      calendarDates: [],
      serviceIds: ['wk'],
    });
    expect(classifyPauseVsLoss({ services, restartDate: null, hasLaterService: false })).toEqual({ kind: 'loss', restartDate: null, note: null });
  });

  it('reads a loss for a line with no services in the feed at all', () => {
    expect(classifyPauseVsLoss({ services: [], restartDate: null, hasLaterService: false }).kind).toBe('loss');
  });

  it('escalates a normal calendar resumption: weekdays and dates present, restart later', () => {
    const services = pauseLossServices({
      calendar: [weekdayCal('term', '20270111', '20270509')],
      calendarDates: [added('term', '20270111')],
      serviceIds: ['term'],
    });
    expect(classifyPauseVsLoss({ services, restartDate: '20270111', hasLaterService: true }).kind).toBe('escalate');
  });

  it('escalates mixed services, where only one is dates-only', () => {
    const services = pauseLossServices({
      calendar: [datesOnly('break'), weekdayCal('wk', '20260101', '20261231')],
      calendarDates: [added('break', '20270111')],
      serviceIds: ['break', 'wk'],
    });
    expect(classifyPauseVsLoss({ services, restartDate: '20270111', hasLaterService: true }).kind).toBe('escalate');
  });

  it('escalates a dates-only service with no additions behind its restart', () => {
    const services = pauseLossServices({ calendar: [datesOnly('break')], calendarDates: [], serviceIds: ['break'] });
    expect(classifyPauseVsLoss({ services, restartDate: '20270111', hasLaterService: true }).kind).toBe('escalate');
  });

  it('escalates when a restart is claimed but no later service backs it', () => {
    const services = pauseLossServices({
      calendar: [datesOnly('break')],
      calendarDates: [added('break', '20270111')],
      serviceIds: ['break'],
    });
    expect(classifyPauseVsLoss({ services, restartDate: '20270111', hasLaterService: false }).kind).toBe('escalate');
  });
});
