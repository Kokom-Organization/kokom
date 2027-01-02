import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useGroupApi } from '../../groups/context.tsx';
import { ErrorBanner } from '../../groups/components/ErrorBanner.tsx';
import type { EventItem } from '../types.ts';
import { loadRsvpSummary } from '../rsvp-summary.ts';
import { useEventApi } from '../context.tsx';
import { Filters, SearchField } from '../../../workspace/components.tsx';

export function EventListPage({ embedded = false }: { embedded?: boolean }) {
  const { id: groupId = '' } = useParams();
  const groupApi = useGroupApi();
  const eventApi = useEventApi();
  const user = groupApi.getCurrentUser();
  const [filter, setFilter] = useState<'ALL' | 'UPCOMING' | 'PAST' | 'CANCELED'>('UPCOMING');
  const [search, setSearch] = useState('');

  const groupQuery = useQuery({
    queryKey: ['group', groupId, user.id],
    queryFn: () => groupApi.getGroup(groupId),
    enabled: Boolean(groupId),
  });

  const eventsQuery = useInfiniteQuery({
    queryKey: ['events', groupId, user.id, 'pages'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => eventApi.listGroupEvents(groupId, pageParam, 50),
    getNextPageParam: (page) => page.nextCursor || undefined,
    enabled: Boolean(groupId),
    retry: false,
  });

  const allEvents = eventsQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const filtered = allEvents
    .filter((event) =>
      `${event.title} ${event.place ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()),
    )
    .filter((event) => {
      if (filter === 'UPCOMING')
        return !event.canceledAt && new Date(event.startsAt).getTime() >= Date.now();
      if (filter === 'PAST')
        return !event.canceledAt && new Date(event.startsAt).getTime() < Date.now();
      if (filter === 'CANCELED') return Boolean(event.canceledAt);
      return true;
    })
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());

  return (
    <section className="kg-page">
      <div className="kg-row-between">
        <div>
          {!embedded && (
            <Link to={`/groups/${groupId}`} className="kg-link kg-small">
              ← Back to Group Dashboard
            </Link>
          )}
          {embedded ? <h2>Events</h2> : <h1>Events — {groupQuery.data?.name ?? '...'}</h1>}
          <p className="kg-muted">Plan hangouts, collect RSVPs, and call the group.</p>
        </div>
        <div className="kg-row">
          <Link
            to={embedded ? `/groups/${groupId}?attach=event` : `/groups/${groupId}/events/new`}
            className="kg-btn kg-btn-primary"
          >
            + Create Event
          </Link>
        </div>
      </div>

      <div className="ws-overview-toolbar kg-mt">
        <SearchField
          label="Search group events"
          value={search}
          onChange={setSearch}
          placeholder="Search events"
        />
        <Filters
          label="Event filters"
          value={filter}
          onChange={setFilter}
          options={[
            ['UPCOMING', 'Upcoming'],
            ['ALL', 'All events'],
            ['PAST', 'Past'],
            ['CANCELED', 'Canceled'],
          ]}
        />
      </div>

      <ErrorBanner error={groupQuery.error ?? eventsQuery.error} />

      {eventsQuery.isLoading ? (
        <p className="kg-muted kg-mt">Loading events...</p>
      ) : eventsQuery.error ? null : filtered.length === 0 ? (
        <div className="kg-card kg-empty kg-mt">
          <p>No events found for this filter.</p>
          <Link
            to={embedded ? `/groups/${groupId}?attach=event` : `/groups/${groupId}/events/new`}
            className="kg-btn kg-btn-primary"
          >
            Create the first event
          </Link>
        </div>
      ) : (
        <div className="ws-event-list">
          {filtered.map((event) => {
            return (
              <article key={event.id} className="ws-event-row">
                <time className="ws-date-tile" dateTime={event.startsAt}>
                  <span>
                    {new Date(event.startsAt).toLocaleDateString(undefined, { month: 'short' })}
                  </span>
                  <strong>{new Date(event.startsAt).getDate()}</strong>
                </time>
                <div className="ws-event-copy">
                  <div className="kg-row-between">
                    <h2>
                      <Link to={`/events/${event.id}`} className="kg-link">
                        {event.title}
                      </Link>
                    </h2>
                    {event.canceledAt ? (
                      <span className="kg-badge kg-badge-danger">Canceled</span>
                    ) : null}
                  </div>
                  <p className="kg-muted kg-small">
                    {new Date(event.startsAt).toLocaleString()}
                    {event.place ? ` • ${event.place}` : ''}
                  </p>
                  {event.description && <p className="ke-desc">{event.description}</p>}
                  <div className="kg-row-between kg-mt-sm">
                    <EventAttendance event={event} />
                    <Link to={`/events/${event.id}`} className="kg-btn kg-btn-secondary">
                      Open
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {eventsQuery.hasNextPage && (
        <button
          type="button"
          className="kg-btn kg-btn-secondary kg-mt"
          disabled={eventsQuery.isFetchingNextPage}
          onClick={() => void eventsQuery.fetchNextPage()}
        >
          Load more events
        </button>
      )}
    </section>
  );
}

function EventAttendance({ event }: { event: EventItem }) {
  const api = useEventApi();
  const user = useGroupApi().getCurrentUser();
  const summary = useQuery({
    queryKey: ['rsvps', event.id, user.id],
    queryFn: () => loadRsvpSummary(api, event.id),
  });
  const mine = summary.data?.items.find((rsvp) => rsvp.userId === user.id)?.status;
  return (
    <span className="kg-muted kg-small">
      {summary.isLoading
        ? 'Loading responses...'
        : summary.error
          ? 'Responses unavailable'
          : `${summary.data?.counts.YES ?? 0} going | ${summary.data?.counts.MAYBE ?? 0} maybe${mine ? ` | You: ${mine.toLowerCase()}` : ''}`}
    </span>
  );
}
