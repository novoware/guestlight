import { UpdatePrompt } from '../hooks/UpdatePrompt';

export default function Studio() {
  return (
    <main className="screen" data-testid="studio">
      <h1>Studio</h1>
      <p>The host's library workshop. Coming in Phase 5.</p>
      <UpdatePrompt />
    </main>
  );
}
