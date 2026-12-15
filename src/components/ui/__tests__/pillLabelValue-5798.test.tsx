import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PillLabelValue } from '../PillCount';
import { PILL_COUNT } from '../../../styles';
import { timeChipContent } from '../../Interval/pickers';
import { PERIOD_LABELS } from '../../../hooks/useIntervalStats';
import { NOW_PERIOD_LABEL, PILL_VALUE_SEPARATOR, TIME_LABEL } from '../../../../shared/noticeCopy';

// CIV-5798 (Ryan, 2026-12-14, picked 1: "Should this use this style for PM Peak or whatever word instead like non
// bolded"): a pill pairing a label with a value ("Now · PM peak") shows the value light, from PILL_COUNT, like "Live 12".
const SRC = resolve(__dirname, '../../..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
    return /\.tsx$/.test(name) ? [path] : [];
  });
}

describe('pill label and value (CIV-5798)', () => {
  it('shows the label in the pill weight and the value, after the separator, in PILL_COUNT', () => {
    const { container } = render(<span>{timeChipContent(true, 'evening')}</span>);
    const value = container.querySelector('span > span > span');
    expect(value?.className).toBe(PILL_COUNT);
    expect(value?.textContent).toBe(`${PILL_VALUE_SEPARATOR} ${PERIOD_LABELS.evening}`);
    expect(container.textContent).toBe(`${NOW_PERIOD_LABEL} ${PILL_VALUE_SEPARATOR} ${PERIOD_LABELS.evening}`);
  });

  it('shows only the label when there is no value', () => {
    expect(timeChipContent(false, 'evening')).toBe(TIME_LABEL);
    expect(timeChipContent(true, 'all')).toBe(TIME_LABEL);
  });

  it('PillLabelValue is the one place the value style is applied to a paired pill', () => {
    const { container } = render(<span><PillLabelValue label="A" value="B" /></span>);
    expect(container.querySelector('span > span > span')?.className).toBe(PILL_COUNT);
  });

  it('no chip shows a label and value as one plain string', () => {
    // A chip's face (ChipMenu label=, a Studio menu's chip:) never takes the joined string; it takes PillLabelValue.
    const bad = files(SRC).flatMap(path => {
      const text = readFileSync(path, 'utf8');
      const hits = [
        ...text.matchAll(/label=\{\s*(timeChipLabel|nowPeriodChipLabel)\(/g),
        ...text.matchAll(/<ChipMenu[^>]*label=\{`[^`]*·/g),
        ...text.matchAll(/<ChipMenu[^>]*label="[^"]*·/g),
      ];
      return hits.length ? [relative(SRC, path)] : [];
    });
    expect(bad).toEqual([]);
  });
});
