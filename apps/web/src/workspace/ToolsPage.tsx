import { useQueries } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ErrorBanner } from '../features/groups/components/ErrorBanner.tsx';
import { useCallApi } from '../features/calls/context.tsx';
import { CallHistoryDetails } from '../features/calls/CallHistoryDetails.tsx';
import { CallAttendance } from '../features/calls/CallAttendance.tsx';
import { useEventApi } from '../features/events/context.tsx';
import { Icon } from '../ui/Icon.tsx';
import { useWorkspaceGroups } from './groups.ts';
import { GroupAvatar } from './Workspace.tsx';
import { sections, sectionFor } from './sections.ts';
import { EmptyState, Filters, SearchField, SectionHeader } from './components.tsx';

export function ToolsPage() {
  const section = sectionFor(useLocation().pathname),
    tool = sections[section];
  const list = useWorkspaceGroups(),
    calls = useCallApi(),
    events = useEventApi();
  const [search, setSearch] = useState(''),
    [filter, setFilter] = useState('all');
  const callQueries = useQueries({
    queries:
      section === 'calls'
        ? list.groups.map((g) => ({
            queryKey: ['workspace-calls', g.id],
            queryFn: () => calls.history(g.id),
            staleTime: 15000,
            refetchInterval: 15000,
          }))
        : [],
  });
  const eventQueries = useQueries({
    queries:
      section === 'events'
        ? list.groups.map((g) => ({
            queryKey: ['workspace-events', g.id],
            queryFn: () => events.listGroupEvents(g.id, undefined, 50),
            staleTime: 15000,
          }))
        : [],
  });
  const matches = (value: string) => value.toLowerCase().includes(search.trim().toLowerCase());
  const groups = list.groups.filter(
    (g) => matches(g.name) && (filter !== 'active' || !g.disbandedAt),
  );
  const eventRows = eventQueries
    .flatMap((q, i) => (q.data?.items ?? []).map((event) => ({ event, group: list.groups[i] })))
    .filter(
      ({ event: e, group: g }) =>
        matches(`${e.title} ${g.name} ${e.place ?? ''}`) &&
        (filter === 'past'
          ? !e.canceledAt && Date.parse(e.startsAt) < Date.now()
          : filter === 'canceled'
            ? Boolean(e.canceledAt)
            : !e.canceledAt && Date.parse(e.startsAt) >= Date.now()),
    )
    .sort((a, b) =>
      filter === 'past'
        ? b.event.startsAt.localeCompare(a.event.startsAt)
        : a.event.startsAt.localeCompare(b.event.startsAt),
    );
  const callRows = callQueries
    .flatMap((q, i) => (q.data?.items ?? []).map((call) => ({ call, group: list.groups[i] })))
    .filter(
      ({ call: c, group: g }) =>
        matches(g.name) &&
        (filter !== 'video' || c.videoEnabled) &&
        (filter !== 'voice' || !c.videoEnabled),
    )
    .sort((a, b) => b.call.createdAt.localeCompare(a.call.createdAt));
  const queries = section === 'calls' ? callQueries : section === 'events' ? eventQueries : [];
  const pending = list.isPending || queries.some((q) => q.isPending),
    failed = queries.some((q) => q.isError);
  const options: ReadonlyArray<readonly [string, string]> =
    section === 'events'
      ? [
          ['all', 'Upcoming'],
          ['past', 'Past'],
          ['canceled', 'Canceled'],
        ]
      : section === 'calls'
        ? [
            ['all', 'All calls'],
            ['voice', 'Voice'],
            ['video', 'Video'],
          ]
        : section === 'media'
          ? [
              ['all', 'Photos'],
              ['voice', 'Voice notes'],
              ['album', 'Earlier albums'],
            ]
          : [
              ['all', 'All groups'],
              ['active', 'Active'],
            ];
  const count =
    section === 'events' ? eventRows.length : section === 'calls' ? callRows.length : groups.length;
  return (
    <section className={`ws-tools kg-page${section === 'calls' ? ' ws-call-history' : ''}`}>
      <SectionHeader
        title={
          section === 'calls' ? 'Call History' : section === 'groups' ? 'Your groups' : tool.title
        }
        description={section === 'calls' ? '' : tool.description}
        action={
          section === 'calls' ? (
            <span className="ws-call-count">{callRows.length} calls</span>
          ) : (
            <Link className="kg-btn kg-btn-primary" to="/groups/new">
              <Icon name="plus" size={17} />
              Create group
            </Link>
          )
        }
      />
      <div className="ws-overview-toolbar">
        <SearchField
          label={`Search ${tool.title.toLowerCase()}`}
          value={search}
          onChange={setSearch}
          placeholder={
            section === 'calls'
              ? 'Search by name…'
              : section === 'events'
                ? 'Search events or groups'
                : 'Search groups'
          }
        />
        {section !== 'calls' && (
          <Filters
            label={`${tool.title} filters`}
            value={filter}
            options={options}
            onChange={setFilter}
          />
        )}
      </div>
      <ErrorBanner error={list.error} />
      {list.isError && (
        <button className="kg-btn kg-btn-secondary" onClick={() => void list.refetch()}>
          Try again
        </button>
      )}
      {failed && (
        <div className="kg-alert kg-alert-warn" role="status">
          Some groups could not be loaded.{' '}
          <button
            className="kg-btn kg-btn-secondary"
            onClick={() => queries.filter((q) => q.isError).forEach((q) => void q.refetch())}
          >
            Retry
          </button>
        </div>
      )}
      {pending && (
        <p className="ws-loading" role="status">
          Loading {tool.title.toLowerCase()}…
        </p>
      )}
      {!pending && !list.isError && !failed && count === 0 && (
        <EmptyState
          icon={tool.icon}
          title={
            search
              ? 'No matches found'
              : section === 'events'
                ? 'No events in this view'
                : section === 'calls'
                  ? 'No calls yet'
                  : 'Your groups will appear here'
          }
          action={
            <Link
              to={list.groups[0] ? `/groups/${list.groups[0].id}${tool.suffix}` : '/groups/new'}
            >
              {list.groups[0] ? 'Open a group' : 'Create your first group'}
            </Link>
          }
        >
          {search
            ? 'Try another name or change your filters.'
            : section === 'calls'
              ? 'Select a group to start a voice or video call.'
              : section === 'events'
                ? 'Select a group to plan an event and collect responses.'
                : 'Create a group or join with an invitation.'}
        </EmptyState>
      )}
      {section === 'events' && (
        <div className="ws-agenda">
          {eventRows.map(({ event: e, group: g }) => (
            <Link className="ws-agenda-row" key={e.id} to={`/events/${e.id}`}>
              <time className="ws-date-tile" dateTime={e.startsAt}>
                <span>
                  {new Date(e.startsAt).toLocaleDateString(undefined, { month: 'short' })}
                </span>
                <strong>{new Date(e.startsAt).getDate()}</strong>
              </time>
              <div>
                <h2>{e.title}</h2>
                <p>
                  {g.name} ·{' '}
                  {new Date(e.startsAt).toLocaleTimeString(undefined, {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  {e.place ? ` · ${e.place}` : ''}
                </p>
              </div>
              <Icon name="arrow" size={18} />
            </Link>
          ))}
        </div>
      )}
      {section === 'calls' && (
        <div className="ws-agenda">
          {callRows.map(({ call: c, group: g }) => (
            <article className="ws-call-record" key={c.id} aria-label={`Call in ${g.name}`}>
              <div className="ws-agenda-row">
                <GroupAvatar name={g.name} id={g.id} image={g.avatarUrl} />
                <div>
                  <h2>{g.name}</h2>
                  <CallHistoryDetails call={c} />
                </div>
              </div>
              <CallAttendance call={c} />
              {c.status !== 'ENDED' && (
                <Link
                  className="ws-call-join"
                  to={`/groups/${g.id}/calls/${c.id}?video=${c.videoEnabled ? '1' : '0'}`}
                  state={{ autoJoin: true }}
                >
                  Join ongoing call <Icon name="call" size={15} />
                </Link>
              )}
            </article>
          ))}
        </div>
      )}
      {!['events', 'calls'].includes(section) && (
        <div className="ws-tool-groups">
          {groups.map((g) => (
            <Link
              key={g.id}
              className="ws-tool-group"
              to={`/groups/${g.id}${section === 'media' && filter === 'album' ? '/album' : tool.suffix}${section === 'media' && filter === 'voice' ? '?kind=VOICE' : ''}`}
            >
              <GroupAvatar name={g.name} id={g.id} image={g.avatarUrl} />
              <div>
                <h2>{g.name}</h2>
                <p>
                  {g.disbandedAt
                    ? 'Read-only group'
                    : section === 'groups'
                      ? 'Members, information & settings'
                      : section === 'media'
                        ? filter === 'voice'
                          ? 'Shared voice notes'
                          : filter === 'album'
                            ? 'Earlier photo album'
                            : 'Shared photos'
                        : tool.description}
                </p>
              </div>
              <Icon name="arrow" size={18} />
            </Link>
          ))}
        </div>
      )}
      {queries.some((q) => q.data?.nextCursor) && (
        <p className="ws-overview-note">
          Recent items from loaded groups. Open a group for its complete history.
        </p>
      )}
      {list.hasNextPage && (
        <button
          className="kg-btn kg-btn-secondary"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {list.isFetchingNextPage ? 'Loading…' : 'Load more groups'}
        </button>
      )}
      {section === 'media' && (
        <p className="ws-overview-note">
          Encrypted documents and videos remain in their encrypted conversations.{' '}
          <Link to="/private">Open private conversations</Link>
        </p>
      )}
      {section === 'groups' && (
        <Link className="ws-location-link" to="/invites">
          <Icon name="invite" size={18} />
          Join with an invitation
          <Icon name="arrow" size={16} />
        </Link>
      )}
    </section>
  );
}
