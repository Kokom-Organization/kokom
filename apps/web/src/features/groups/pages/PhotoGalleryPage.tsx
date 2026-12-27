import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useGroupApi } from '../context.tsx';
import { ErrorBanner } from '../components/ErrorBanner.tsx';
import { ConfirmAction } from '../components/ConfirmAction.tsx';
import { PhotoUploadForm } from '../components/PhotoUploadForm.tsx';
import type { Photo } from '../types.ts';

function PhotoCard({
  photo,
  canDelete,
  onDelete,
}: {
  photo: Photo;
  canDelete: boolean;
  onDelete: () => void;
}) {
  const api = useGroupApi();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const url = useQuery({
    queryKey: ['photo-url', photo.id],
    queryFn: () => api.getPhotoDownloadUrl(photo.id),
    enabled: !photo.previewUrl,
    staleTime: 60000,
    refetchInterval: 240000,
  });
  const src = photo.previewUrl || url.data?.downloadUrl;
  const image =
    src && !failed ? (
      <img
        src={src}
        alt={`Photo shared by ${api.getUserName(photo.uploaderId)}`}
        className="kg-photo-thumb"
        loading="lazy"
        onError={() => setFailed(true)}
      />
    ) : (
      <span className="kg-photo-placeholder">
        {url.isLoading ? 'Loading photo...' : 'Preview unavailable'}
      </span>
    );
  return (
    <figure className="kg-card kg-photo-card">
      <button
        type="button"
        className="kg-photo-open"
        aria-label="View photo"
        onClick={() => setOpen(true)}
      >
        {image}
      </button>
      <figcaption className="kg-photo-meta">
        <strong>{api.getUserName(photo.uploaderId)}</strong>
        <p className="kg-muted kg-small">
          {new Date(photo.createdAt).toLocaleDateString()} |{' '}
          {(photo.sizeBytes / 1048576).toFixed(1)} MB
        </p>
        <ErrorBanner error={url.error} />
        {failed && (
          <button
            type="button"
            className="kg-btn kg-btn-secondary"
            onClick={() => {
              setFailed(false);
              void url.refetch();
            }}
          >
            Retry preview
          </button>
        )}
        <div className="kg-row">
          {src && (
            <a
              className="kg-btn kg-btn-secondary"
              href={src}
              target="_blank"
              rel="noreferrer"
              download
            >
              Open original
            </a>
          )}
          {canDelete && (
            <button type="button" className="kg-btn kg-btn-danger" onClick={onDelete}>
              Delete photo
            </button>
          )}
        </div>
      </figcaption>
      {open && <PhotoViewer src={src} onClose={() => setOpen(false)} />}
    </figure>
  );
}

function PhotoViewer({ src, onClose }: { src?: string; onClose: () => void }) {
  // Native dialog supplies keyboard focus management and Escape dismissal.
  return (
    <dialog
      ref={(node) => {
        if (node && !node.open) node.showModal();
      }}
      className="kg-modal kg-photo-viewer"
      aria-label="Photo preview"
      onCancel={onClose}
    >
      <button autoFocus type="button" className="kg-btn kg-btn-secondary" onClick={onClose}>
        Close preview
      </button>
      {src ? (
        <img src={src} alt="Full size group photo" className="kg-upload-preview kg-mt" />
      ) : (
        <p>Photo could not be loaded. Close and retry the preview.</p>
      )}
    </dialog>
  );
}

export function PhotoGalleryPage({ embedded = false }: { embedded?: boolean }) {
  const { id = '' } = useParams();
  const api = useGroupApi();
  const client = useQueryClient();
  const user = api.getCurrentUser();
  const [deleting, setDeleting] = useState<Photo | null>(null);
  const group = useQuery({
    queryKey: ['group', id, user.id],
    queryFn: () => api.getGroup(id),
    enabled: Boolean(id),
  });
  const photos = useInfiniteQuery({
    queryKey: ['photos', id, user.id, 'pages'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.listPhotos(id, pageParam, 30),
    getNextPageParam: (page) => page.nextCursor || undefined,
    enabled: Boolean(id),
  });
  const remove = useMutation({
    mutationFn: (photoId: string) => api.deletePhoto(photoId),
    onSuccess: () => {
      setDeleting(null);
      void client.invalidateQueries({ queryKey: ['photos', id] });
    },
    onError: () => setDeleting(null),
  });
  const items = photos.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <section className="kg-page">
      {!embedded && (
        <Link to={`/groups/${id}`} className="kg-link kg-small">
          Back to group
        </Link>
      )}
      {embedded ? <h2>Shared photos</h2> : <h1>Photos - {group.data?.name ?? 'Your group'}</h1>}
      <p className="kg-muted">Keep your group’s shared moments in one place.</p>
      <ErrorBanner error={group.error ?? photos.error ?? remove.error} />
      {!embedded && group.data && !group.data.disbandedAt && <PhotoUploadForm groupId={id} />}
      {photos.isLoading ? (
        <p role="status">Loading your album...</p>
      ) : !photos.error && items.length === 0 ? (
        <div className="kg-card kg-empty kg-mt">
          <h2>{embedded ? 'No earlier album photos' : 'Your album starts here'}</h2>
          <p>
            {embedded
              ? 'Photos you send in chat appear in Media.'
              : 'Choose a photo above to share your first memory.'}
          </p>
        </div>
      ) : null}
      <div className="kg-photo-grid kg-mt">
        {items.map((photo) => (
          <PhotoCard
            key={photo.id}
            photo={photo}
            canDelete={
              !group.data?.disbandedAt &&
              (photo.uploaderId === user.id || group.data?.ownerId === user.id)
            }
            onDelete={() => {
              remove.reset();
              setDeleting(photo);
            }}
          />
        ))}
      </div>
      {photos.hasNextPage && (
        <button
          type="button"
          className="kg-btn kg-btn-secondary kg-mt"
          disabled={photos.isFetchingNextPage}
          onClick={() => void photos.fetchNextPage()}
        >
          {photos.isFetchingNextPage ? 'Loading...' : 'Load more photos'}
        </button>
      )}
      {deleting && (
        <ConfirmAction
          title="Delete this photo?"
          label="Delete photo"
          pending={remove.isPending}
          onClose={() => setDeleting(null)}
          onConfirm={() => remove.mutate(deleting.id)}
        >
          This removes the photo from the group album for everyone.
        </ConfirmAction>
      )}
    </section>
  );
}
