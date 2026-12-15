import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import ExpandDialog from '../ExpandDialog';
import { EXPAND_DIALOG_NARROW_WIDTH, EXPAND_DIALOG_TABBED_HEIGHT, EXPAND_DIALOG_WIDTH } from '../../../styles';

afterEach(cleanup);

// CIV-5975 (Ryan, twice: "I said prev that the panel shoudlnt change size between tabs"): a fixed-size dialog keeps the width it
// opened with and one set height, whatever its caller passes or shows next.
describe('ExpandDialog fixedSize (CIV-5975)', () => {
  const dialog = (width: string, body: string) => (
    <ExpandDialog fixedSize title="Link" ariaLabel="Link" closeLabel="Close" onClose={() => {}} width={width}><p>{body}</p></ExpandDialog>
  );

  it('keeps its opening width and set height when the width or content changes', () => {
    const { rerender } = render(dialog(EXPAND_DIALOG_WIDTH, 'short'));
    const before = screen.getByTestId('expand-dialog-panel').className;
    expect(before).toContain(EXPAND_DIALOG_WIDTH);
    expect(before).toContain(EXPAND_DIALOG_TABBED_HEIGHT);
    rerender(dialog(EXPAND_DIALOG_NARROW_WIDTH, 'a much longer tab '.repeat(50)));
    const panel = screen.getByTestId('expand-dialog-panel');
    expect(panel.className).toBe(before);
    expect(panel.style.height).toBe('');
  });

  it('a dialog without fixedSize follows its width and has no set height', () => {
    render(<ExpandDialog title="Chart" ariaLabel="Chart" closeLabel="Close" onClose={() => {}} width={EXPAND_DIALOG_NARROW_WIDTH}><p>x</p></ExpandDialog>);
    const c = screen.getByTestId('expand-dialog-panel').className;
    expect(c).toContain(EXPAND_DIALOG_NARROW_WIDTH);
    expect(c).not.toContain(EXPAND_DIALOG_TABBED_HEIGHT);
  });
});
