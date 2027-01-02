import { useRef, useState } from 'react';
import { Avatar } from './Avatar.tsx';

async function preparePicture(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw new Error('Choose a JPEG, PNG or WebP picture.');
  if (file.size > 8 * 1024 * 1024) throw new Error('Choose a picture smaller than 8 MB.');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (
      !image.naturalWidth ||
      !image.naturalHeight ||
      image.naturalWidth * image.naturalHeight > 40_000_000
    )
      throw new Error('This picture is too large. Choose a smaller image.');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Your browser could not prepare this picture.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 256);
    const size = Math.min(image.naturalWidth, image.naturalHeight);
    ctx.drawImage(
      image,
      (image.naturalWidth - size) / 2,
      (image.naturalHeight - size) / 2,
      size,
      size,
      0,
      0,
      256,
      256,
    );
    for (const quality of [0.82, 0.68, 0.54, 0.4, 0.3]) {
      const result = canvas.toDataURL('image/jpeg', quality);
      if (result.length <= 32000) return result;
    }
    throw new Error('This picture could not be resized. Please choose another.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function PicturePicker({
  value,
  name,
  label = 'Profile picture',
  disabled = false,
  onChange,
  onBusy,
}: {
  value?: string | null;
  name: string;
  label?: string;
  disabled?: boolean;
  onChange: (value: string | null) => void;
  onBusy?: (busy: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="app-picture-picker">
      <Avatar image={value} name={name} className="app-picture-preview" />
      <div>
        <strong>{label}</strong>
        <p>JPG, PNG or WebP · up to 8 MB</p>
        <div className="app-picture-actions">
          <button
            type="button"
            className="ki-btn ki-btn-secondary"
            disabled={disabled || working}
            onClick={() => input.current?.click()}
          >
            {working ? 'Preparing picture…' : 'Choose picture'}
          </button>
          {value && (
            <button
              type="button"
              className="app-remove-picture"
              disabled={disabled || working}
              onClick={() => {
                setError('');
                onChange(null);
              }}
            >
              Remove picture
            </button>
          )}
        </div>
        <input
          ref={input}
          hidden
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label={label}
          disabled={disabled || working}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            setWorking(true);
            onBusy?.(true);
            setError('');
            try {
              onChange(await preparePicture(file));
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : 'Could not read this picture.');
            } finally {
              setWorking(false);
              onBusy?.(false);
            }
          }}
        />
        {error && (
          <p role="alert" className="app-picture-error">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
