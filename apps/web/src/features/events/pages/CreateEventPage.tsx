import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ErrorBanner } from '../../groups/components/ErrorBanner.tsx';
import { useEventApi } from '../context.tsx';
import type { EventItem } from '../types.ts';

function defaultStartLocal(): string {
  const date = new Date(Date.now() + 24 * 3_600_000);
  date.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CreateEventPage({
  embedded = false,
  onCreated,
  onCancel,
  onBusy,
}: {
  embedded?: boolean;
  onCreated?: (event: EventItem) => Promise<void>;
  onCancel?: () => void;
  onBusy?: (busy: boolean) => void;
}) {
  const { id: groupId = '' } = useParams();
  const eventApi = useEventApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState('');
  const [place, setPlace] = useState('');
  const [startsAt, setStartsAt] = useState(defaultStartLocal);
  const [description, setDescription] = useState('');
  const [created, setCreated] = useState<EventItem | null>(null);
  const shareMutation = useMutation({
    mutationFn: async (event: EventItem) => {
      await onCreated?.(event);
    },
  });

  const createMutation = useMutation({
    mutationFn: () =>
      eventApi.createEvent(groupId, {
        title: title.trim(),
        place: place.trim() || undefined,
        description: description.trim() || undefined,
        startsAt: new Date(startsAt).toISOString(),
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['events', groupId] });
      if (onCreated) {
        setCreated(created);
        shareMutation.mutate(created);
      } else navigate(`/events/${created.id}`);
    },
  });
  useEffect(() => {
    onBusy?.(createMutation.isPending || shareMutation.isPending);
  }, [createMutation.isPending, shareMutation.isPending, onBusy]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    createMutation.mutate();
  }

  if (created && onCreated)
    return (
      <div className="kg-card">
        <h3>{created.title}</h3>
        <p>Event saved. Finish sharing it to the chat.</p>
        <ErrorBanner error={shareMutation.error} />
        <button
          type="button"
          className="kg-btn kg-btn-primary"
          disabled={shareMutation.isPending}
          onClick={() => shareMutation.mutate(created)}
        >
          {shareMutation.isPending ? 'Sharing event...' : 'Retry sharing event'}
        </button>
      </div>
    );
  return (
    <section className="kg-page kg-narrow">
      <div className="kg-row-between">
        {!embedded && <h1>Create Event</h1>}
        {!embedded && (
          <Link to={`/groups/${groupId}/events`} className="kg-btn kg-btn-ghost">
            ← Back to Events
          </Link>
        )}
      </div>

      <div className="kg-card">
        <ErrorBanner error={createMutation.error} onDismiss={() => createMutation.reset()} />

        <form className="kg-form" onSubmit={handleSubmit}>
          <label className="kg-field">
            <span>Title</span>
            <input
              type="text"
              placeholder="e.g. Sunset Dinner"
              maxLength={160}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              required
            />
          </label>
          <label className="kg-field">
            <span>Date & time</span>
            <input
              type="datetime-local"
              value={startsAt}
              onChange={(event) => setStartsAt(event.target.value)}
              required
            />
          </label>
          <label className="kg-field">
            <span>Place (optional)</span>
            <input
              type="text"
              placeholder="e.g. Curlies Beach Shack, Anjuna"
              maxLength={200}
              value={place}
              onChange={(event) => setPlace(event.target.value)}
            />
          </label>
          <label className="kg-field">
            <span>Description (optional)</span>
            <textarea
              rows={3}
              maxLength={2000}
              placeholder="Add timing notes, directions, or agenda..."
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <div className="kg-row">
            <button
              type="submit"
              className="kg-btn kg-btn-primary"
              disabled={createMutation.isPending || !title.trim()}
            >
              {createMutation.isPending ? 'Creating...' : 'Create Event'}
            </button>
            {onCancel ? (
              <button type="button" className="kg-btn kg-btn-secondary" onClick={onCancel}>
                Cancel
              </button>
            ) : (
              <Link to={`/groups/${groupId}/events`} className="kg-btn kg-btn-secondary">
                Cancel
              </Link>
            )}
          </div>
        </form>
      </div>
    </section>
  );
}
