import { useState } from 'react';

// A button that asks first: the first tap shows the question, the second does the thing.
export function ConfirmButton({
  label, confirmLabel, cancelLabel = 'Cancel', onConfirm, className,
}: {
  label: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  className?: string;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button className={className} onClick={() => setAsking(true)}>{label}</button>;
  return (
    <span className="confirm">
      <button className="danger" onClick={() => { setAsking(false); onConfirm(); }}>{confirmLabel}</button>
      <button onClick={() => setAsking(false)}>{cancelLabel}</button>
    </span>
  );
}
