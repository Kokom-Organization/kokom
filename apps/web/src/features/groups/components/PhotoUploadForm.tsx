import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useGroupApi } from '../context.tsx';
import { uploadPhoto } from '../photo-upload.ts';
import { ErrorBanner } from './ErrorBanner.tsx';

export function PhotoUploadForm({ groupId }: { groupId: string }) {
  const api = useGroupApi();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!file) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const upload = useMutation({
    mutationFn: (selected: File) => uploadPhoto(api, groupId, selected),
    onSuccess: () => {
      setFile(null);
      if (input.current) input.current.value = '';
      setNotice('Photo added to your album.');
      void queryClient.invalidateQueries({ queryKey: ['photos', groupId] });
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    if (file) {
      setNotice('');
      upload.mutate(file);
    }
  }
  return (
    <form className="kg-card kg-form" onSubmit={submit} aria-label="Upload photo">
      <h2>Add a photo</h2>
      <p className="kg-muted kg-small">
        Choose a JPEG, PNG or WebP, up to{' '}
        {(api.getRules()['media.maxImageBytes'] / 1048576).toFixed(0)} MB. Only your group can view
        it.
      </p>
      <ErrorBanner error={upload.error} onDismiss={() => upload.reset()} />
      {notice && (
        <p className="kg-alert kg-alert-success" role="status">
          {notice}
        </p>
      )}
      <label className="kg-field">
        <span>Choose photo</span>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={upload.isPending}
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setNotice('');
            upload.reset();
          }}
        />
      </label>
      {preview && <img src={preview} alt="Selected photo" className="kg-upload-preview" />}
      <button type="submit" className="kg-btn kg-btn-primary" disabled={!file || upload.isPending}>
        {upload.isPending ? 'Uploading photo...' : 'Upload photo'}
      </button>
    </form>
  );
}
