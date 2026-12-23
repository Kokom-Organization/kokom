import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useGroupApi } from '../../groups/context.tsx';
import { ErrorBanner } from '../../groups/components/ErrorBanner.tsx';
import { useEventApi } from '../context.tsx';

export function EventListPage() {
  const { id: groupId = '' } = useParams();
  const groupApi = useGroupApi();
  const eventApi = useEventApi();
  const user = groupApi.getCurrentUser();
  const [filter, setFilter] = useState<'ALL' | 'UPCOMING' | 'CANCELED'>('ALL');
  const [featureEvents, setFeatureEvents] = useState(eventApi.getRules()['feature.events']);

  const groupQuery = useQuery({
    queryKey: ['group', groupId, user.id],
    queryFn: () => groupApi.getGroup(groupId),
    enabled: Boolean(groupId),
  });

  const eventsQuery = useQuery({
    queryKey: ['events', groupId, featureEvents],
    queryFn: () => eventApi.listGroupEvents(groupId, undefined, 50),
    enabled: Boolean(groupId),
    retry: false,
  });

  function toggleFeatureEvents() {
    const next = !featureEvents;
    eventApi.setFeatureEvents(next);
    setFeatureEvents(next);
  }

  const allEvents = eventsQuery.data?.items ?? [];
  const filtered = allEvents.filter((event) => {
    if (filter === 'UPCOMING') return !event.canceledAt;
    if (filter === 'CANCELED') return Boolean(event.canceledAt);
    return true;
  });

  return (
    <section className="kg-page">
      <div className="kg-row-between">
        <div>
          <Link to={`/groups/${groupId}`} className="kg-link kg-small">
            ← Back to Group Dashboard
          </Link>
          <h1>Events — {groupQuery.data?.name ?? '...'}</h1>
          <p className="kg-muted">Plan hangouts, collect RSVPs, and call the group.</p>
        </div>
        <div className="kg-row">
          <label className="kg-row kg-small">
            <input type="checkbox" checked={featureEvents} onChange={toggleFeatureEvents} />
            Simulate <code>feature.events</code>
          </label>
          <Link to={`/groups/${groupId}/events/new`} className="kg-btn kg-btn-primary">
            + Create Event
          </Link>
        </div>
      </div>

      <div className="kg-row kg-mt-sm">
        {(['ALL', 'UPCOMING', 'CANCELED'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            className={`kg-btn ${filter === tab ? 'kg-btn-primary' : 'kg-btn-secondary'}`}
            onClick={() => setFilter(tab)}
          >
            {tab}
          </button>
        ))}
      </div>

      <ErrorBanner error={groupQuery.error ?? eventsQuery.error} />

      {eventsQuery.isLoading ? (
        <p className="kg-muted kg-mt">Loading events...</p>
      ) : eventsQuery.error ? null : filtered.length === 0 ? (
        <div className="kg-card kg-empty kg-mt">
          <p>No events found for this filter.</p>
          <Link to={`/groups/${groupId}/events/new`} className="kg-btn kg-btn-primary">
            Create the first event
          </Link>
        </div>
      ) : (
        <div className="kg-card-grid">
          {filtered.map((event) => {
            const counts = eventApi.getRsvpCounts(event.id);
            const myRsvp = eventApi.getMyRsvp(event.id);
            return (
              <article key={event.id} className="kg-card">
                <div className="kg-row-between">
                  <h2>
                    <Link to={`/events/${event.id}`} className="kg-link">
                      {event.title}
                    </Link>
                  </h2>
                  {event.canceledAt ? (
                    <span className="kg-badge kg-badge-danger">Canceled</span>
                  ) : myRsvp ? (
                    <span className="kg-badge kg-badge-ok">You: {myRsvp}</span>
                  ) : (
                    <span className="kg-badge kg-badge-muted">No RSVP</span>
                  )}
                </div>
                <p className="kg-muted kg-small">
                  {new Date(event.startsAt).toLocaleString()}
                  {event.place ? ` • ${event.place}` : ''}
                </p>
                {event.description && <p className="ke-desc">{event.description}</p>}
                <div className="kg-row-between kg-mt-sm">
                  <span className="kg-muted kg-small">
                    Yes: {counts.YES} • Maybe: {counts.MAYBE} • No: {counts.NO}
                  </span>
                  <Link to={`/events/${event.id}`} className="kg-btn kg-btn-secondary">
                    Open
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
