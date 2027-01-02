import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../ui/Icon.tsx';
import { useGroupApi } from '../groups/context.tsx';
import { money } from '../expenses/money.ts';
import type { Message } from './api.tsx';
import { LocationMessage } from './LocationMessage.tsx';

export function SharedPhoto({ message }: { message: Message }) {
  const groups = useGroupApi();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const photo = useQuery({
    queryKey: ['photo-url', message.shared?.id],
    queryFn: () => groups.getPhotoDownloadUrl(message.shared!.id),
    enabled: Boolean(message.shared?.id),
    staleTime: 60000,
    refetchInterval: 240000,
    retry: false,
  });
  if (!message.shared) return <p>Photo unavailable.</p>;
  return (
    <div className="chat-shared-photo">
      {photo.data && !failed ? (
        <button
          type="button"
          className="chat-photo-button"
          aria-label="View shared photo"
          onClick={() => setOpen(true)}
        >
          <img
            src={photo.data.downloadUrl}
            alt="Shared group photo"
            loading="lazy"
            onError={() => setFailed(true)}
          />
        </button>
      ) : (
        <p className="chat-photo-unavailable">
          {photo.isPending ? 'Loading photo...' : 'Photo removed or unavailable.'}
          {(photo.error || failed) && (
            <button
              type="button"
              onClick={() => {
                setFailed(false);
                void photo.refetch();
              }}
            >
              Retry photo
            </button>
          )}
        </p>
      )}
      {open && photo.data && (
        <dialog
          className="kg-modal chat-photo-dialog"
          aria-label="Shared photo"
          ref={(node) => {
            if (node && !node.open) node.showModal();
          }}
          onCancel={() => setOpen(false)}
        >
          <button
            autoFocus
            type="button"
            className="kg-btn kg-btn-secondary"
            onClick={() => setOpen(false)}
          >
            Close photo
          </button>
          <img src={photo.data.downloadUrl} alt="Shared group photo full size" />
          <a href={photo.data.downloadUrl} target="_blank" rel="noreferrer" className="kg-link">
            Open original
          </a>
        </dialog>
      )}
    </div>
  );
}

export function SharedMessage({ message }: { message: Message }) {
  if (message.type === 'PHOTO') return <SharedPhoto message={message} />;
  if (message.type === 'LOCATION') return <LocationMessage message={message} />;
  const shared = message.shared;
  if (!shared) return <p>Shared item unavailable.</p>;
  const href =
    message.type === 'EXPENSE'
      ? `/groups/${message.groupId}/expenses?expense=${shared.id}`
      : message.type === 'EVENT'
        ? `/events/${shared.id}`
        : `/groups/${message.groupId}/location`;
  return (
    <Link className="chat-shared-card" to={href}>
      <span className="chat-shared-icon">
        <Icon
          name={
            message.type === 'EXPENSE' ? 'wallet' : message.type === 'EVENT' ? 'calendar' : 'map'
          }
          size={25}
        />
      </span>
      <span>
        <small>
          {message.type === 'EXPENSE'
            ? 'Shared expense'
            : message.type === 'EVENT'
              ? 'Event'
              : 'Live location'}
        </small>
        <b>{shared.title}</b>
        {message.type === 'EXPENSE' && shared.totalCents !== undefined && (
          <span>{money(shared.totalCents)}</span>
        )}
        {message.type === 'EVENT' && shared.startsAt && (
          <span>{new Date(shared.startsAt).toLocaleString()}</span>
        )}
        <em>
          {message.type === 'EXPENSE'
            ? 'View expense'
            : message.type === 'EVENT'
              ? 'View event'
              : 'View map'}{' '}
          <Icon name="arrow" size={13} />
        </em>
      </span>
    </Link>
  );
}
