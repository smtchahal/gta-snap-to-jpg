import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import UpdatePrompt from '../UpdatePrompt';
import * as analytics from '../../helpers/analytics';
import { offerUpdate } from '../../helpers/appUpdate';

const renderWithUpdate = () => {
  const apply = vi.fn();
  render(<UpdatePrompt />);
  act(() => offerUpdate(apply));
  return apply;
};

describe('UpdatePrompt', () => {
  it('renders nothing when no update is available', () => {
    const { container } = render(<UpdatePrompt />);
    expect(container).toBeEmptyDOMElement();
  });

  it('applies and tracks the update when Update is clicked', async () => {
    const trackEventSpy = vi.spyOn(analytics, 'trackEvent');
    const apply = renderWithUpdate();
    expect(screen.getByRole('status')).toHaveTextContent(
      /a new version is available/i,
    );

    await userEvent.click(screen.getByRole('button', { name: /update/i }));

    expect(apply).toHaveBeenCalledOnce();
    expect(trackEventSpy).toHaveBeenCalledWith('pwa_update_accepted');
  });

  it('hides without updating when Dismiss is clicked', async () => {
    const apply = renderWithUpdate();

    await userEvent.click(screen.getByRole('button', { name: /dismiss/i }));

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(apply).not.toHaveBeenCalled();
  });
});
