import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useGroupApi } from '../../groups/context.tsx';
import { ErrorBanner } from '../../groups/components/ErrorBanner.tsx';
import { useEventApi } from '../context.tsx';
import { loadRsvpSummary } from '../rsvp-summary.ts';
import type { RsvpStatus } from '../types.ts';

const RSVP_OPTIONS: Array<{ status: RsvpStatus; label: string; hint: string }> = [
  { status: 'YES', label: 'Yes', hint: "I'm going" },
  { status: 'MAYBE', label: 'Maybe', hint: 'Not sure yet' },
  { status: 'NO', label: 'No', hint: "Can't make it" },
];

export function RsvpCards({ eventId, disabled }: { eventId: string; disabled?: boolean }) {
  const eventApi = useEventApi();
  const groupApi = useGroupApi();
  const queryClient = useQueryClient();
  const user = groupApi.getCurrentUser();
  const [filter, setFilter] = useState<RsvpStatus | 'ALL'>('ALL');

  const rsvpsQuery = useQuery({
    queryKey: ['rsvps', eventId, user.id],
    queryFn: () => loadRsvpSummary(eventApi, eventId),
  });

  const rsvpMutation = useMutation({
    mutationFn: (status: RsvpStatus) => eventApi.putRsvp(eventId, status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['rsvps', eventId] });
      void queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });

  const counts = rsvpsQuery.data?.counts ?? eventApi.getRsvpCounts(eventId);
  const myStatus =
    rsvpMutation.data?.status ??
    rsvpsQuery.data?.items.find((rsvp) => rsvp.userId === user.id)?.status ??
    eventApi.getMyRsvp(eventId);
  const items = (rsvpsQuery.data?.items ?? []).filter(
    (rsvp) => filter === 'ALL' || rsvp.status === filter,
  );

  return (
    <div className="kg-card">
      <div className="kg-row-between">
        <h3>RSVP</h3>
        {myStatus && <span className="kg-badge kg-badge-ok">Your response: {myStatus}</span>}
      </div>

      <ErrorBanner error={rsvpsQuery.error ?? rsvpMutation.error} />

      <div className="ke-rsvp-grid kg-mt-sm">
        {RSVP_OPTIONS.map((option) => {
          const active = myStatus === option.status;
          return (
            <button
              key={option.status}
              type="button"
              className={`ke-rsvp-card ${active ? 'ke-rsvp-active' : ''}`}
              aria-pressed={active}
              disabled={disabled || rsvpMutation.isPending}
              onClick={() => rsvpMutation.mutate(option.status)}
            >
              <span className="ke-rsvp-count">{counts[option.status]}</span>
              <span className="ke-rsvp-label">{option.label}</span>
              <span className="kg-muted kg-small">{option.hint}</span>
            </button>
          );
        })}
      </div>

      <div className="kg-row-between kg-mt">
        <strong className="kg-small">Responses</strong>
        <div className="kg-row">
          {(['ALL', 'YES', 'MAYBE', 'NO'] as const).map((status) => (
            <button
              key={status}
              type="button"
              className={`kg-btn kg-small ${filter === status ? 'kg-btn-primary' : 'kg-btn-ghost'}`}
              onClick={() => setFilter(status)}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {rsvpsQuery.isLoading ? (
        <p className="kg-muted kg-small">Loading responses...</p>
      ) : items.length === 0 ? (
        <p className="kg-muted kg-small">No responses for this filter yet.</p>
      ) : (
        <ul className="kg-list kg-mt-sm">
          {items.map((rsvp) => (
            <li key={rsvp.id} className="kg-list-item kg-row-between">
              <span>
                {groupApi.getUserName(rsvp.userId)}
                {rsvp.userId === user.id ? ' (You)' : ''}
              </span>
              <span
                className={`kg-badge ${
                  rsvp.status === 'YES'
                    ? 'kg-badge-ok'
                    : rsvp.status === 'NO'
                      ? 'kg-badge-danger'
                      : 'kg-badge-muted'
                }`}
              >
                {rsvp.status}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
