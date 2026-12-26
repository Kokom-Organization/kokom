import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { useGroupApi } from '../groups/context.tsx';
import { ErrorBanner } from '../groups/components/ErrorBanner.tsx';

export function IncomingCallBanner() {
  const groups = useGroupApi();
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [error, setError] = useState<unknown>(null);
  function acknowledge(id: string) {
    setDismissed((ids) => [...ids, id]);
    void groups.markNotificationRead(id).catch(setError);
  }
  const notifications = useQuery({
    queryKey: ['incoming-calls', groups.getCurrentUser().id],
    queryFn: () => groups.listNotifications(undefined, 50),
    refetchInterval: 5000,
  });
  const ringing =
    notifications.data?.items
      .filter(
        (n) => n.title === 'Incoming call' && !n.readAt && n.groupId && !dismissed.includes(n.id),
      )
      .slice(0, 3) ?? [];
  return (
    <>
      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      {ringing.map((n) => (
        <div className="kg-alert kg-alert-success" role="status" key={n.id}>
          <div>
            <strong>Incoming group call</strong>
            <p>{n.body}</p>
          </div>
          <Link
            className="kg-btn kg-btn-primary"
            to={`/groups/${n.groupId}/calls`}
            onClick={() => {
              acknowledge(n.id);
            }}
          >
            View call
          </Link>
          <button
            className="kg-btn kg-btn-secondary"
            onClick={() => {
              acknowledge(n.id);
            }}
          >
            Dismiss
          </button>
        </div>
      ))}
    </>
  );
}
