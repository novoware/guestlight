import wordmarkUrl from '../../brand/wordmark-on-dark.svg';

// The GuestLight logo with its name, for dark backgrounds (every screen of the app is dark).
// The files live in brand/; see brand/README.md for the rules (don't recolor or stretch it).
const RATIO = 603 / 128;

export function Wordmark({ height = 48 }: { height?: number }) {
  return (
    <img
      className="brand-wordmark"
      src={wordmarkUrl}
      alt="GuestLight"
      width={Math.round(height * RATIO)}
      height={height}
      style={{ height }}
      draggable={false}
    />
  );
}
