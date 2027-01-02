import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useGroupApi } from '../../groups/context.tsx';
import { ErrorBanner } from '../../groups/components/ErrorBanner.tsx';
import { ConfirmAction } from '../../groups/components/ConfirmAction.tsx';
import { CallGroupButton } from '../components/CallGroupButton.tsx';
import { RsvpCards } from '../components/RsvpCards.tsx';
import { useEventApi } from '../context.tsx';
import { downloadCalendar } from '../calendar.ts';

export function EventDetailPage() {
  const { id: eventId = '' } = useParams();
  const groupApi = useGroupApi();
  const eventApi = useEventApi();
  const queryClient = useQueryClient();
  const user = groupApi.getCurrentUser();

  const [confirmCancel, setConfirmCancel] = useState(false);
  const [startsAt, setStartsAt] = useState('');
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [place, setPlace] = useState('');
  const [description, setDescription] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const eventQuery = useQuery({
    queryKey: ['event', eventId],
    queryFn: () => eventApi.getEvent(eventId),
    enabled: Boolean(eventId),
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      eventApi.updateEvent(eventId, {
        title: title.trim(),
        startsAt: new Date(startsAt).toISOString(),
        place: place.trim() || null,
        description: description.trim() || null,
      }),
    onSuccess: () => {
      setEditing(false);
      setNotice('Event updated.');
      void queryClient.invalidateQueries({ queryKey: ['event', eventId] });
      void queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => eventApi.cancelEvent(eventId),
    onSuccess: () => {
      setConfirmCancel(false);
      setNotice('Event canceled.');
      void queryClient.invalidateQueries({ queryKey: ['event', eventId] });
      void queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });

  if (eventQuery.isLoading) {
    return (
      <section className="kg-page">
        <p className="kg-muted">Loading event...</p>
      </section>
    );
  }

  if (eventQuery.error || !eventQuery.data) {
    return (
      <section className="kg-page">
        <ErrorBanner error={eventQuery.error} />
        <Link to="/groups" className="kg-btn kg-btn-secondary">
          ← Back to Groups
        </Link>
      </section>
    );
  }

  const event = eventQuery.data;
  const isCreator = event.createdBy === user.id;

  function openEdit() {
    const date = new Date(event.startsAt);
    setStartsAt(
      new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16),
    );
    setTitle(event.title);
    setPlace(event.place ?? '');
    setDescription(event.description ?? '');
    setNotice(null);
    setEditing(true);
  }

  function handleSave(formEvent: FormEvent) {
    formEvent.preventDefault();
    updateMutation.mutate();
  }

  return (
    <section className="kg-page">
      <div className="kg-row-between">
        <div>
          <Link to={`/groups/${event.groupId}/events`} className="kg-link kg-small">
            ← Back to Group Events
          </Link>
          <div className="kg-row">
            <h1>{event.title}</h1>
            {event.canceledAt && <span className="kg-badge kg-badge-danger">Canceled</span>}
          </div>
          <p className="kg-muted">
            {new Date(event.startsAt).toLocaleString()}
            {event.place ? ` • ${event.place}` : ''} • Created by{' '}
            <strong>{groupApi.getUserName(event.createdBy)}</strong>
          </p>
        </div>
        <button
          type="button"
          className="kg-btn kg-btn-secondary"
          onClick={() => downloadCalendar(event)}
        >
          Add to calendar
        </button>
        {isCreator && !event.canceledAt && (
          <div className="kg-row">
            <button type="button" className="kg-btn kg-btn-secondary" onClick={openEdit}>
              Edit
            </button>
            <button
              type="button"
              className="kg-btn kg-btn-danger"
              disabled={cancelMutation.isPending}
              onClick={() => setConfirmCancel(true)}
            >
              {cancelMutation.isPending ? 'Canceling...' : 'Cancel Event'}
            </button>
          </div>
        )}
      </div>

      <ErrorBanner error={updateMutation.error ?? cancelMutation.error} />
      {notice && <div className="kg-alert kg-alert-success">{notice}</div>}

      {editing ? (
        <form className="kg-card kg-form kg-mt" onSubmit={handleSave}>
          <h3>Edit Event</h3>
          <label className="kg-field">
            <span>Title</span>
            <input
              type="text"
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </label>
          <label className="kg-field">
            <span>Date &amp; time</span>
            <input
              type="datetime-local"
              required
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />
          </label>
          <label className="kg-field">
            <span>Place</span>
            <input
              type="text"
              maxLength={200}
              value={place}
              onChange={(e) => setPlace(e.target.value)}
            />
          </label>
          <label className="kg-field">
            <span>Description</span>
            <textarea
              rows={3}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <div className="kg-row">
            <button
              type="submit"
              className="kg-btn kg-btn-primary"
              disabled={updateMutation.isPending}
            >
              Save changes
            </button>
            <button
              type="button"
              className="kg-btn kg-btn-secondary"
              onClick={() => setEditing(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        event.description && (
          <div className="kg-card kg-mt">
            <h3>Details</h3>
            <p>{event.description}</p>
          </div>
        )
      )}

      {confirmCancel && (
        <ConfirmAction
          title="Cancel this event?"
          label="Cancel event"
          pending={cancelMutation.isPending}
          onClose={() => setConfirmCancel(false)}
          onConfirm={() =>
            cancelMutation.mutate(undefined, { onError: () => setConfirmCancel(false) })
          }
        >
          The event will stay visible as canceled and members can no longer RSVP.
        </ConfirmAction>
      )}
      <div className="ke-detail-stack kg-mt">
        <CallGroupButton eventId={event.id} disabled={Boolean(event.canceledAt)} />
        <RsvpCards eventId={event.id} disabled={Boolean(event.canceledAt)} />
      </div>
    </section>
  );
}
