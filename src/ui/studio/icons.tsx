import type { ReactNode } from 'react';

// Plain line icons in the text colour, like Remote's tabs. They sit beside a label, so screen
// readers skip them.
const Icon = ({ children }: { children: ReactNode }) => (
  <svg className="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const SongsIcon = () => (
  <Icon>
    <circle cx="6.5" cy="18" r="3" />
    <circle cx="17.5" cy="16" r="3" />
    <path d="M9.5 18V5l11-2v13" />
  </Icon>
);
export const AddIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v8M8 12h8" />
  </Icon>
);
export const ListsIcon = () => (
  <Icon>
    <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
  </Icon>
);
export const ReportsIcon = () => (
  <Icon>
    <path d="M4 20h16M7 16v-5M12 16V5M17 16v-8" />
  </Icon>
);
export const TransferIcon = () => (
  <Icon>
    <path d="M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4" />
  </Icon>
);
export const SettingsIcon = () => (
  <Icon>
    <path d="M4 7h9M19 7h1M4 17h1M11 17h9" />
    <circle cx="16" cy="7" r="2.5" />
    <circle cx="8" cy="17" r="2.5" />
  </Icon>
);
export const SearchIcon = () => (
  <Icon>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l5 5" />
  </Icon>
);
// The sparkles that usually mean "AI".
export const SparkleIcon = () => (
  <Icon>
    <path d="M10 4l1.8 5.2L17 11l-5.2 1.8L10 18l-1.8-5.2L3 11l5.2-1.8z" />
    <path d="M18.5 3v4M16.5 5h4M18.5 16v4M16.5 18h4" />
  </Icon>
);
export const GuestsIcon = () => (
  <Icon>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M3 20c.7-3.500 3-5 6-5s5.3 1.500 6 5M16 5a3.500 3.500 0 010 6.500M18 15.5c1.600.8 2.600 2.300 3 4.500" />
  </Icon>
);
