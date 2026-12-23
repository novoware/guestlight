import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { TabBar } from './TabBar';

afterEach(cleanup);

describe('the Remote tab bar', () => {
  it('has the four tabs in order, each an icon with no visible text but a name for screen readers', () => {
    render(<TabBar tab="find" onSelect={() => {}} />);
    const tabs = within(screen.getByRole('tablist')).getAllByRole('tab');
    expect(tabs.map((t) => t.getAttribute('aria-label'))).toEqual(['Find', 'Browse', 'Now Playing', 'Me']);
    for (const t of tabs) {
      const icon = t.querySelector('svg')!;
      expect(icon).toBeInTheDocument();
      expect(icon).toHaveAttribute('aria-hidden', 'true'); // the button's name is the label, not the picture
      expect(t.textContent).toBe(''); // nothing to read on screen
    }
  });

  it('marks only the chosen tab as selected', () => {
    render(<TabBar tab="now" onSelect={() => {}} />);
    expect(screen.getByRole('tab', { name: 'Now Playing' })).toHaveAttribute('aria-selected', 'true');
    for (const name of ['Find', 'Browse', 'Me']) {
      expect(screen.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'false');
    }
  });

  it('tells which tab was tapped', () => {
    const onSelect = vi.fn();
    render(<TabBar tab="find" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Browse' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Me' }));
    expect(onSelect.mock.calls).toEqual([['browse'], ['me']]);
  });
});
