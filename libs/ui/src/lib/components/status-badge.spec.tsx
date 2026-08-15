import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ApplicationStatus, APPLICATION_STATUS_PRESENTATION } from '@los/shared';
import { ApplicationStatusBadge, RiskIndicator } from './status-badge';

describe('ApplicationStatusBadge', () => {
  it('renders the agreed label rather than the raw enum value', () => {
    render(<ApplicationStatusBadge status={ApplicationStatus.CONDITIONALLY_APPROVED} />);
    expect(screen.getByText('Conditionally approved')).toBeDefined();
    expect(screen.queryByText('CONDITIONALLY_APPROVED')).toBeNull();
  });

  it('renders a label for every status', () => {
    // Guards the mapping: adding a status to the enum without adding its
    // presentation would otherwise surface as a blank badge in production.
    for (const status of Object.values(ApplicationStatus)) {
      const { unmount } = render(<ApplicationStatusBadge status={status} />);
      expect(screen.getByText(APPLICATION_STATUS_PRESENTATION[status].label)).toBeDefined();
      unmount();
    }
  });

  it('never conveys status by colour alone', () => {
    // Accessibility requirement: a colour-blind user, or anyone reading a
    // printed loan file in greyscale, must still be able to read the status.
    const { container } = render(<ApplicationStatusBadge status={ApplicationStatus.REJECTED} />);
    expect(container.textContent?.trim()).toBe('Declined');
  });

  it('applies the danger intent to a decline', () => {
    const { container } = render(<ApplicationStatusBadge status={ApplicationStatus.REJECTED} />);
    expect(container.querySelector('span')?.className).toContain('danger');
  });

  it('applies the success intent to an approval', () => {
    const { container } = render(<ApplicationStatusBadge status={ApplicationStatus.APPROVED} />);
    expect(container.querySelector('span')?.className).toContain('success');
  });
});

describe('RiskIndicator', () => {
  it('describes the grade and the scale to assistive technology', () => {
    // "C" alone does not say whether the scale ends at E or at J, nor which end
    // is worse. The accessible name has to carry that.
    render(<RiskIndicator grade="C" />);
    const scale = screen.getByRole('img');
    expect(scale.getAttribute('aria-label')).toContain('Risk grade C of 5');
  });

  it('renders without the scale when suppressed', () => {
    render(<RiskIndicator grade="A" showScale={false} />);
    expect(screen.queryByRole('img')).toBeNull();
  });
});
