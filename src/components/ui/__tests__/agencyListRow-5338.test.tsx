import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AgencyListRow } from '../AgencyList';
import Tag from '../Tag';

// CIV-5338 (Ryan's screenshot: "Durham Region Transit · Oshawa" and "Grand River Transit · Waterloo Region" wrapping
// mid-place, and uneven gaps between rows).
describe('agency list row (CIV-5338)', () => {
  it('keeps the place whole, with the break before its dot, not inside it', () => {
    const { container } = render(<AgencyListRow primary="Grand River Transit" secondary="Waterloo Region" />);
    const place = [...container.querySelectorAll('span')].find(s => s.textContent === '· Waterloo Region')!;
    expect(place.className).toContain('whitespace-nowrap');
    expect(place.previousSibling?.textContent?.endsWith(' ')).toBe(true);
  });

  it('holds its tags to one text line, so a tagged row is no taller than an untagged one', () => {
    const { container } = render(<AgencyListRow primary="York Region Transit" secondary="Vaughan" tags={<Tag>Live</Tag>} />);
    expect(container.querySelector('span.rounded-full, .rounded-full')!.parentElement!.className).toMatch(/\bh-4\b/);
  });
});
