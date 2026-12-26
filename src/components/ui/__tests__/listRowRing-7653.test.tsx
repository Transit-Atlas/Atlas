// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ListRow from '../ListRow';

// CIV-7653: a panel cuts off anything outside its rows, so a ring drawn round a row showed only above and below it.
describe('ListRow keyboard focus ring', () => {
  it('is drawn inside the row, whatever the row looks like', () => {
    render(<><ListRow>a</ListRow><ListRow variant="spaced" selected>b</ListRow><ListRow variant="agency" className="gap-3">c</ListRow></>);
    for (const row of screen.getAllByRole('button')) expect(row.className).toContain('focus-visible:-outline-offset-2!');
  });
});
