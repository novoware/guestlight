import { cleanup, render, screen } from '@testing-library/react';
import Privacy from './Privacy';

afterEach(cleanup);

const link = (name: RegExp) => screen.getByRole('link', { name });

describe('the privacy page', () => {
  it('links to YouTube’s terms and Google’s privacy policy, as YouTube requires', () => {
    render(<Privacy />);
    expect(link(/YouTube Terms of Service/)).toHaveAttribute('href', 'https://www.youtube.com/t/terms');
    expect(link(/Google Privacy Policy/)).toHaveAttribute('href', 'https://policies.google.com/privacy');
  });

  it('shows the operator’s contact: a web address or an email', () => {
    render(<Privacy contact="https://forms.gle/abc" />);
    expect(link(/Contact the operator/)).toHaveAttribute('href', 'https://forms.gle/abc');
    cleanup();
    render(<Privacy contact="ops@example.com" />);
    expect(link(/ops@example.com/)).toHaveAttribute('href', 'mailto:ops@example.com');
  });

  it('says who to ask when no contact is set, and never makes a script link', () => {
    for (const contact of [undefined, '', 'javascript:alert(1)']) {
      render(<Privacy contact={contact} />);
      expect(screen.getByText(/whoever invited you/)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Contact the operator/ })).not.toBeInTheDocument();
      cleanup();
    }
  });
});
