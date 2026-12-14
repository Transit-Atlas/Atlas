// CIV-5475 (Ryan: "do we do this on other cards or no"): Studio Live's route card read "← Back to York Region Transit" and then a
// "York Region Transit" heading. A back link that names the agency is the agency link, so the agency isn't named again, as on the
// map's card; a back link to somewhere else ("← Near You") keeps the agency under it.
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import RouteCardTitle from '../RouteCardTitle';

const props = { routeShortName: '605', routeLongName: 'Viva Orange', agencyName: 'York Region Transit', onAgencyClick: () => {} };

describe('the route card names its agency once (CIV-5475)', () => {
  it('a back link naming the agency hides the agency heading', () => {
    render(<RouteCardTitle {...props} back={{ to: 'York Region Transit', onClick: () => {} }} />);
    expect(screen.getAllByText(/York Region Transit/)).toHaveLength(1);
  });

  it('a back link elsewhere keeps the agency under it', () => {
    render(<RouteCardTitle {...props} back={{ to: 'Near You', onClick: () => {} }} />);
    expect(screen.getByText(/Near You/)).toBeTruthy();
    expect(screen.getAllByText(/York Region Transit/)).toHaveLength(1);
  });
});
