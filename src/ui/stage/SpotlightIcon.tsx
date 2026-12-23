// A simple stage spotlight: a tilted lamp on a stand, throwing a beam. Drawn in the button's
// own text color. Decorative: the words beside it say what the button does.
export function SpotlightIcon() {
  return (
    <svg className="spotlight-icon" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g transform="rotate(35 7.5 9.5)">
        <path d="M13 6L28 -1V20L13 13z" fill="currentColor" fillOpacity="0.28" stroke="none" />
        <rect x="2" y="5" width="11" height="9" rx="2" fill="currentColor" />
      </g>
      <path d="M5 17v11M1.5 29h7" />
    </svg>
  );
}
