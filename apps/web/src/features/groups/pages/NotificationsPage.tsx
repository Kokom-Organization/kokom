import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useGroupApi } from '../context.tsx';
import { ErrorBanner } from '../components/ErrorBanner.tsx';

function privateRoom(notification: { title: string; body: string }) {
  if (notification.title !== 'Incoming private call') return null;
  try {
    const id = JSON.parse(notification.body).roomId;
    return typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function NotificationsPage({ embedded = false }: { embedded?: boolean }) {
  const api = useGroupApi();
  const queryClient = useQueryClient();
  const user = api.getCurrentUser();
  const [onlyUnread, setOnlyUnread] = useState(false);

  const notificationsQuery = useQuery({
    queryKey: ['notifications', user.id],
    queryFn: () => api.listNotifications(undefined, 50),
    refetchInterval: 15000,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => api.markNotificationRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const allItems = notificationsQuery.data?.items ?? [];
  const unreadCount = allItems.filter((item) => !item.readAt).length;
  const visible = onlyUnread ? allItems.filter((item) => !item.readAt) : allItems;

  return (
    <section className="kg-page kg-narrow">
      <div className="kg-row-between">
        <div>
          {embedded ? <h2>Recent notifications</h2> : <h1>Notifications</h1>}
          <p className="kg-muted">
            {unreadCount} unread for <strong>{user.name}</strong>
          </p>
        </div>
        <label className="kg-row kg-small">
          <input
            type="checkbox"
            checked={onlyUnread}
            onChange={(event) => setOnlyUnread(event.target.checked)}
          />
          Unread only
        </label>
      </div>

      <ErrorBanner error={notificationsQuery.error ?? markReadMutation.error} />

      <div className="kg-card">
        {notificationsQuery.isLoading ? (
          <p className="kg-muted">Loading notifications...</p>
        ) : visible.length === 0 ? (
          <p className="kg-muted">No notifications to show.</p>
        ) : (
          <ul className="kg-list">
            {visible.map((notification) => (
              <li
                key={notification.id}
                className={`kg-list-item kg-row-between ${notification.readAt ? '' : 'kg-unread'}`}
              >
                <div>
                  <strong>{notification.title}</strong>
                  <p>
                    {privateRoom(notification)
                      ? 'Someone in your circle is calling.'
                      : notification.body}
                  </p>
                  <div className="kg-muted kg-small">
                    {new Date(notification.createdAt).toLocaleString()}
                    {privateRoom(notification) && (
                      <>
                        {' '}
                        ·{' '}
                        <Link
                          className="kg-link"
                          to={`/private/${privateRoom(notification)}/calls`}
                        >
                          Open private call
                        </Link>
                      </>
                    )}
                    {notification.groupId && (
                      <>
                        {' '}
                        •{' '}
                        <Link className="kg-link" to={`/groups/${notification.groupId}`}>
                          Open group
                        </Link>
                      </>
                    )}
                  </div>
                </div>
                {notification.readAt ? (
                  <span className="kg-badge kg-badge-muted">Read</span>
                ) : (
                  <button
                    type="button"
                    className="kg-btn kg-btn-secondary"
                    disabled={markReadMutation.isPending}
                    onClick={() => markReadMutation.mutate(notification.id)}
                  >
                    Mark read
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
