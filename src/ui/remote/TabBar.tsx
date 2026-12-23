import type { ReactNode } from 'react';

export type Tab = 'find' | 'browse' | 'now' | 'me';

// Plain line icons, drawn in the text color. They are decorative: the label under each one
// names the tab.
const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  {
    id: 'find',
    label: 'Find',
    icon: (
      <Icon>
        <circle cx="11" cy="11" r="6.5" />
        <path d="M16 16l5 5" />
      </Icon>
    ),
  },
  {
    id: 'browse',
    label: 'Browse',
    icon: (
      <Icon>
        <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
        <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
      </Icon>
    ),
  },
  {
    id: 'now',
    label: 'Now Playing',
    icon: (
      <Icon>
        <path d="M4 6h10M4 12h7M4 18h7" />
        <path d="M15 12l6 3.5-6 3.5z" fill="currentColor" />
      </Icon>
    ),
  },
  {
    id: 'me',
    label: 'Me',
    icon: (
      <Icon>
        <circle cx="12" cy="8" r="4" />
        <path d="M4.5 20.5c1-4 4-6 7.5-6s6.5 2 7.5 6" />
      </Icon>
    ),
  },
];

export function TabBar({ tab, onSelect }: { tab: Tab; onSelect: (tab: Tab) => void }) {
  return (
    <div role="tablist" className="tabs">
      {TABS.map((t) => (
        <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => onSelect(t.id)}>
          {t.icon}
          <span>{t.label}</span>
        </button>
      ))}
    </div>
  );
}
