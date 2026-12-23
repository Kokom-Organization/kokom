import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useGroupApi } from '../context.tsx';
import { makeSvgPhoto } from '../dummy-data.ts';
import { ErrorBanner } from './ErrorBanner.tsx';

export function PhotoUploadForm({ groupId }: { groupId: string }) {
  const api = useGroupApi();
  const queryClient = useQueryClient();
  const rules = api.getRules();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | undefined>();
  const [sampleName, setSampleName] = useState('Beach Sunset');
  const [sampleSizeMb, setSampleSizeMb] = useState(2);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const uploadMutation = useMutation({
    mutationFn: async (input: { mimeType: string; sizeBytes: number; previewUrl?: string }) => {
      // Mirrors the real 2-step flow: presigned upload-url -> upload to MinIO -> confirm photo.
      const { objectKey } = await api.requestPhotoUploadUrl(groupId, input);
      return api.confirmPhoto(groupId, {
        objectKey,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        previewUrl: input.previewUrl,
      });
    },
    onSuccess: (photo) => {
      setSelectedFile(null);
      setPreviewUrl(undefined);
      setStatusMessage(
        `Uploaded (${(photo.sizeBytes / 1024 / 1024).toFixed(2)} MB). Thumbnail queued (dummy).`,
      );
      void queryClient.invalidateQueries({ queryKey: ['photos', groupId] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setStatusMessage(null);
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    if (!file) {
      setPreviewUrl(undefined);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPreviewUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setStatusMessage(null);
    if (selectedFile) {
      uploadMutation.mutate({
        mimeType: selectedFile.type || 'image/jpeg',
        sizeBytes: selectedFile.size,
        previewUrl,
      });
      return;
    }
    // Convenient dummy upload without picking a file (also lets testers enter 11 MB to test limit).
    uploadMutation.mutate({
      mimeType: 'image/jpeg',
      sizeBytes: Math.round(sampleSizeMb * 1_048_576),
      previewUrl: makeSvgPhoto(sampleName.trim() || 'Dummy Photo', '#2563eb', '#14b8a6'),
    });
  }

  return (
    <form className="kg-card kg-form" onSubmit={handleSubmit}>
      <h3>Upload photo</h3>
      <p className="kg-muted kg-small">
        Rules: JPEG/PNG/WebP only • Max {(rules['media.maxImageBytes'] / 1024 / 1024).toFixed(0)} MB
        per image • Max {(rules['media.maxGroupStorageBytes'] / 1024 / 1024 / 1024).toFixed(0)} GB
        per group.
      </p>

      {!rules['feature.images'] && (
        <div className="kg-alert kg-alert-warn">
          <strong>FEATURE_DISABLED:</strong> Photo uploads are currently turned off by admin rule{' '}
          <code>feature.images</code>.
        </div>
      )}

      <ErrorBanner error={uploadMutation.error} onDismiss={() => uploadMutation.reset()} />
      {statusMessage && <div className="kg-alert kg-alert-success">{statusMessage}</div>}

      <label className="kg-field">
        <span>Choose an image file (optional in dummy mode)</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleFileChange} />
      </label>

      {previewUrl && <img src={previewUrl} alt="Selected preview" className="kg-upload-preview" />}

      {!selectedFile && (
        <div className="kg-grid-2">
          <label className="kg-field">
            <span>Dummy photo label</span>
            <input
              type="text"
              value={sampleName}
              onChange={(event) => setSampleName(event.target.value)}
            />
          </label>
          <label className="kg-field">
            <span>Simulated size (MB) — try 11 to test limit</span>
            <input
              type="number"
              min={0.1}
              step={0.5}
              value={sampleSizeMb}
              onChange={(event) => setSampleSizeMb(Number(event.target.value))}
            />
          </label>
        </div>
      )}

      <button type="submit" className="kg-btn kg-btn-primary" disabled={uploadMutation.isPending}>
        {uploadMutation.isPending ? 'Uploading...' : 'Request URL & Upload'}
      </button>
    </form>
  );
}
