import { useParams } from 'react-router-dom';
import { UpdatePrompt } from '../hooks/UpdatePrompt';

export default function Remote() {
  const { code } = useParams<{ code: string }>();
  return (
    <main className="screen" data-testid="remote">
      <h1>Remote</h1>
      <p>Room {code}. Guests add songs here. Coming in Phase 4.</p>
      <UpdatePrompt />
    </main>
  );
}
