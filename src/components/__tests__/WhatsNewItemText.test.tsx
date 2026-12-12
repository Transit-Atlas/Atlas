import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { WhatsNewItemText } from '../WhatsNewItemText';
import { UPDATED_TAG } from '../../../shared/noticeCopy';

const item = { lead: 'Lead', text: 'the clause', isNew: true };

describe('WhatsNewItemText', () => {
  it('keeps a bold lead by default and the "lead: text" punctuation and New tag', () => {
    const { container } = render(<p><WhatsNewItemText item={item} /></p>);
    expect(container.querySelector('strong')).toHaveClass('font-black');
    expect(container.textContent).toMatch(/^Lead: the clause\s*New$/);
  });

  it('takes a normal-weight lead when asked', () => {
    const { container } = render(<p><WhatsNewItemText item={item} leadClass="font-normal" /></p>);
    expect(container.querySelector('strong')).toHaveClass('font-normal');
    expect(container.querySelector('strong')).not.toHaveClass('font-black');
  });

  // CIV-4224: a line that improves a feature already out carries an Updated tag, in the same pill as New.
  it('shows an Updated tag on an updated line, and none otherwise', () => {
    const { container } = render(<p><WhatsNewItemText item={{ lead: 'Lead', text: 'the clause', updated: true }} /></p>);
    expect(container.textContent).toMatch(new RegExp(`^Lead: the clause\\s*${UPDATED_TAG}$`));
    const plain = render(<p><WhatsNewItemText item={item} /></p>);
    expect(plain.container.textContent).not.toContain(UPDATED_TAG);
  });
});
