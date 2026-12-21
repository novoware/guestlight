import { useRegisterSW } from 'virtual:pwa-register/react';

// "New version, tap to refresh". Rendered on Remote and Studio. Stage will apply
// updates itself during the "Next up" card, never mid-song (Phase 4).
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) return null;
  return (
    <div className="update-prompt" role="status">
      <span>New version available.</span>
      <button type="button" onClick={() => void updateServiceWorker(true)}>
        Tap to refresh
      </button>
    </div>
  );
}
