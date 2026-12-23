import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useGroupApi } from '../context.tsx';
import { ErrorBanner } from '../components/ErrorBanner.tsx';
import { PhotoUploadForm } from '../components/PhotoUploadForm.tsx';

export function PhotoGalleryPage() {
  const { id = '' } = useParams();
  const api = useGroupApi();
  const queryClient = useQueryClient();
  const user = api.getCurrentUser();
  const rules = api.getRules();

  const [featureImages, setFeatureImages] = useState(rules['feature.images']);
  const [downloadPreview, setDownloadPreview] = useState<{ url: string; key: string } | null>(null);

  const groupQuery = useQuery({
    queryKey: ['group', id, user.id],
    queryFn: () => api.getGroup(id),
    enabled: Boolean(id),
  });

  const photosQuery = useQuery({
    queryKey: ['photos', id, user.id],
    queryFn: () => api.listPhotos(id, undefined, 50),
    enabled: Boolean(id),
  });

  const downloadMutation = useMutation({
    mutationFn: async (photo: { id: string; objectKey: string }) => {
      const res = await api.getPhotoDownloadUrl(photo.id);
      return { url: res.downloadUrl, key: photo.objectKey };
    },
    onSuccess: (payload) => setDownloadPreview(payload),
  });

  const deleteMutation = useMutation({
    mutationFn: (photoId: string) => api.deletePhoto(photoId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['photos', id] });
    },
  });

  function toggleFeatureImages() {
    const next = !featureImages;
    api.setFeatureImages(next);
    setFeatureImages(next);
  }

  const group = groupQuery.data;
  const photos = photosQuery.data?.items ?? [];
  const usedBytes = api.getGroupStorageBytes(id);
  const maxBytes = rules['media.maxGroupStorageBytes'];
  const usedPercent = Math.min(100, (usedBytes / maxBytes) * 100);
  const isOwner = group?.ownerId === user.id;

  return (
    <section className="kg-page">
      <div className="kg-row-between">
        <div>
          <Link to={`/groups/${id}`} className="kg-link kg-small">
            ← Back to Dashboard
          </Link>
          <h1>Photo Album — {group?.name ?? '...'}</h1>
          <p className="kg-muted">
            Storage: {(usedBytes / 1024 / 1024).toFixed(2)} MB /{' '}
            {(maxBytes / 1024 / 1024 / 1024).toFixed(0)} GB ({usedPercent.toFixed(2)}%)
          </p>
        </div>
        <label className="kg-row kg-small">
          <input type="checkbox" checked={featureImages} onChange={toggleFeatureImages} />
          Simulate <code>feature.images</code>
        </label>
      </div>

      <div className="kg-progress">
        <div className="kg-progress-bar" style={{ width: `${usedPercent}%` }} />
      </div>

      <ErrorBanner
        error={
          groupQuery.error ?? photosQuery.error ?? downloadMutation.error ?? deleteMutation.error
        }
      />

      {group && !group.disbandedAt && <PhotoUploadForm groupId={group.id} />}

      <div className="kg-photo-grid kg-mt">
        {photosQuery.isLoading ? (
          <p className="kg-muted">Loading photos...</p>
        ) : photos.length === 0 ? (
          <p className="kg-muted">No photos in this album yet.</p>
        ) : (
          photos.map((photo) => {
            const canDelete = photo.uploaderId === user.id || isOwner;
            return (
              <figure key={photo.id} className="kg-card kg-photo-card">
                <img src={photo.previewUrl} alt={photo.objectKey} className="kg-photo-thumb" />
                <figcaption className="kg-photo-meta">
                  <div className="kg-small">
                    <strong>{api.getUserName(photo.uploaderId)}</strong> •{' '}
                    {(photo.sizeBytes / 1024 / 1024).toFixed(2)} MB
                  </div>
                  <div className="kg-muted kg-small">{photo.mimeType}</div>
                  <div className="kg-row kg-mt-sm">
                    <button
                      type="button"
                      className="kg-btn kg-btn-secondary"
                      onClick={() => downloadMutation.mutate(photo)}
                    >
                      Download URL
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        className="kg-btn kg-btn-danger"
                        disabled={deleteMutation.isPending}
                        onClick={() => deleteMutation.mutate(photo.id)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </figcaption>
              </figure>
            );
          })
        )}
      </div>

      {downloadPreview && (
        <div
          className="kg-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Photo preview"
        >
          <div className="kg-modal">
            <div className="kg-row-between">
              <h3>Presigned Download URL</h3>
              <button
                type="button"
                className="kg-btn kg-btn-ghost"
                onClick={() => setDownloadPreview(null)}
              >
                Close
              </button>
            </div>
            <img
              src={downloadPreview.url}
              alt={downloadPreview.key}
              className="kg-upload-preview"
            />
            <p className="kg-muted kg-small">
              Object key: <code>{downloadPreview.key}</code>
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
