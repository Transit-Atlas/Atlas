import { describe, expect, it } from 'vitest';
import {
  CONTEXT_BREAKS, CONTEXT_COLOURS, INCOME_TOP_CODE, UNRELIABLE_MOE_FRACTION, acsWindow,
  contextClassLabels, contextFillColorExpr, contextNoDataFilter, contextValidFilter, readContext,
} from '../contextLayer';
import {
  CONTEXT_CONTROL_TITLE, CONTEXT_CREDIT_SHORT, CONTEXT_INCOME_TOP, CONTEXT_LEGEND_TITLE_DENSITY, CONTEXT_LEGEND_TITLE_INCOME,
  CONTEXT_NO_DATA_LABEL, CONTEXT_OPTION_DENSITY, CONTEXT_OPTION_INCOME, CONTEXT_OPTION_OFF, contextCreditTitle,
} from '../../../shared/noticeCopy';
import { contextPopupLines } from '../../components/Interval/ContextPopup';

describe('context layer scales', () => {
  it('has four breaks and five colours per metric, ascending', () => {
    for (const metric of ['density', 'income'] as const) {
      expect(CONTEXT_BREAKS[metric]).toHaveLength(4);
      expect(CONTEXT_COLOURS[metric]).toHaveLength(5);
      const b = CONTEXT_BREAKS[metric];
      expect([...b].sort((x, y) => x - y)).toEqual([...b]);
    }
  });

  it('keeps separate scales per metric', () => {
    expect(CONTEXT_BREAKS.density).not.toEqual(CONTEXT_BREAKS.income);
    expect(CONTEXT_COLOURS.density).not.toEqual(CONTEXT_COLOURS.income);
  });

  it('builds a step expression with every break and colour, breaks as lower bounds for both metrics', () => {
    // A step stop takes its colour from that value up, so a value on a break is in the upper class.
    expect(contextFillColorExpr('density')).toEqual(['step', ['get', 'density'], ...[CONTEXT_COLOURS.density[0], 50, CONTEXT_COLOURS.density[1], 300, CONTEXT_COLOURS.density[2], 700, CONTEXT_COLOURS.density[3], 1200, CONTEXT_COLOURS.density[4]]]);
    expect(contextFillColorExpr('income')).toEqual(['step', ['get', 'income'], ...[CONTEXT_COLOURS.income[0], 50000, CONTEXT_COLOURS.income[1], 65000, CONTEXT_COLOURS.income[2], 80000, CONTEXT_COLOURS.income[3], 105000, CONTEXT_COLOURS.income[4]]]);
  });

  it('labels five classes without all-caps', () => {
    const labels = contextClassLabels('income');
    expect(labels).toHaveLength(5);
    expect(labels).toEqual(['Under $50,000', '$50,000–$65,000', '$65,000–$80,000', '$80,000–$105,000', '$105,000 or more']);
    expect(contextClassLabels('density')).toEqual(['Under 50', '50–300', '300–700', '700–1,200', '1,200 or more']);
    for (const l of [...labels, ...contextClassLabels('density')]) expect(/\p{Ll}/u.test(l) || /^[\d$,.–]+$/.test(l)).toBe(true);
  });

  it('names the survey window', () => {
    expect(acsWindow(2023)).toEqual([2019, 2023]);
  });
});

describe('what counts as no reliable figure', () => {
  it('density: a value, or missing', () => {
    expect(readContext('density', { density: 1200 })).toMatchObject({ kind: 'value', value: 1200 });
    expect(readContext('density', {})).toEqual({ kind: 'missing' });
    // The baked income flag does not grey density.
    expect(readContext('density', { density: 10, income_moe_pct: 0.9 })).toMatchObject({ kind: 'value' });
  });

  it('income: missing, too uncertain, or a value with its margin', () => {
    expect(readContext('income', {})).toEqual({ kind: 'missing' });
    expect(readContext('income', { income: 70000 })).toMatchObject({ kind: 'uncertain', marginPct: null });
    expect(readContext('income', { income: 70000, income_moe_pct: UNRELIABLE_MOE_FRACTION + 0.01 })).toMatchObject({ kind: 'uncertain' });
    expect(readContext('income', { income: 70000, income_moe_pct: UNRELIABLE_MOE_FRACTION })).toMatchObject({ kind: 'value', marginPct: UNRELIABLE_MOE_FRACTION });
  });

  it('the too-uncertain line is 50% (Ryan, 2026-10-21): 50% is shown, over 50% is no-data', () => {
    expect(UNRELIABLE_MOE_FRACTION).toBe(0.5);
    expect(readContext('income', { income: 70000, income_moe_pct: 0.45 })).toMatchObject({ kind: 'value' });
    expect(readContext('income', { income: 70000, income_moe_pct: 0.5 })).toMatchObject({ kind: 'value' });
    expect(readContext('income', { income: 70000, income_moe_pct: 0.51 })).toMatchObject({ kind: 'uncertain' });
    expect(JSON.stringify(contextValidFilter('income'))).toContain('0.5');
  });

  it('the approved wording is on screen', () => {
    expect(contextClassLabels('income')).toEqual(['Under $50,000', '$50,000–$65,000', '$65,000–$80,000', '$80,000–$105,000', '$105,000 or more']);
    expect(CONTEXT_LEGEND_TITLE_DENSITY).toBe('People per square kilometre');
    expect(CONTEXT_LEGEND_TITLE_INCOME).toBe('Typical household income');
    expect([CONTEXT_CONTROL_TITLE, CONTEXT_OPTION_OFF, CONTEXT_OPTION_DENSITY, CONTEXT_OPTION_INCOME, CONTEXT_INCOME_TOP, CONTEXT_NO_DATA_LABEL, CONTEXT_CREDIT_SHORT])
      .toEqual(['Neighbourhood shading', 'None', 'Population density', 'Median household income', '$250,000 or more', 'No reliable figure', 'U.S. Census Bureau']);
  });

  it('income at the top code is a valid figure even with a huge margin', () => {
    expect(readContext('income', { income: INCOME_TOP_CODE, income_moe_pct: 0.8 })).toMatchObject({ kind: 'value', topCoded: true });
    expect(readContext('income', { income: INCOME_TOP_CODE })).toMatchObject({ kind: 'value', topCoded: true });
  });

  it('map filters are exact complements', () => {
    expect(contextNoDataFilter('income')).toEqual(['!', contextValidFilter('income')]);
    expect(contextValidFilter('density')).toEqual(['has', 'density']);
  });
});

describe('popup lines', () => {
  it('income shows the value and the margin of error', () => {
    const { lines } = contextPopupLines('income', { income: 63750, income_moe_pct: 0.18 });
    expect(lines).toEqual(['$63,750 a year', 'Could be off by about 18%']);
    expect(contextPopupLines('income', { income: 62000, income_moe_pct: 0.18 }).lines).toEqual(['$62,000 a year', 'Could be off by about 18%']);
  });
  it('top-coded income shows the top code, no margin', () => {
    expect(contextPopupLines('income', { income: INCOME_TOP_CODE, income_moe_pct: 0.5 }).lines).toEqual(['$250,000 or more']);
  });
  it('uncertain and missing figures say so', () => {
    expect(contextPopupLines('income', { income: 50000, income_moe_pct: 0.64 }).lines).toEqual(['Too uncertain to show. It could be off by about 64%.']);
    expect(contextPopupLines('income', {}).lines).toEqual(['No income figure for this area.']);
    expect(contextPopupLines('density', {}).lines).toEqual(['No population figure for this area.']);
  });
  it('density shows a rounded figure', () => {
    expect(contextPopupLines('density', { density: 1161.84 }).lines).toEqual(['1,162 people per square kilometre']);
    expect(contextPopupLines('density', { density: 1240 }).lines).toEqual(['1,240 people per square kilometre']);
  });
  it('the legend steps and the credit hover text read as approved (CIV-524)', () => {
    expect(contextClassLabels('density')).toEqual(['Under 50', '50–300', '300–700', '700–1,200', '1,200 or more']);
    expect(contextCreditTitle(acsWindow(2023))).toBe('Source: U.S. Census Bureau, American Community Survey 5-year estimates (2019–2023) and TIGER/Line boundaries');
  });
});
