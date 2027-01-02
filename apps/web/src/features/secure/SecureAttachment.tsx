import { useEffect, useState } from 'react';
import type { PrivateKey } from './crypto.ts';
import { openAttachment, base64 } from './crypto.ts';
import type { Audience, PlainMessage, SecureMessage } from './types.ts';
import { useSecureApi } from './api.tsx';
import { Icon } from '../../ui/Icon.tsx';
export function SecureAttachment({
  message,
  manifest,
  own,
  sender,
}: {
  message: SecureMessage;
  manifest: NonNullable<PlainMessage['file']>;
  own: PrivateKey;
  sender?: Audience;
}) {
  const api = useSecureApi();
  const [url, setUrl] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  async function open() {
    setBusy(true);
    setError('');
    try {
      if (!sender) throw new Error('Sender identity unavailable');
      const blob = await openAttachment(
        await api.attachment(message.roomId, message.id),
        manifest,
        own,
        sender,
      );
      setUrl(URL.createObjectURL(blob));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open this file.');
    } finally {
      setBusy(false);
    }
  }
  async function saveNative() {
    try {
      const native = (
        window as Window & {
          KokomAndroid?: { saveFile(name: string, type: string, data: string): void };
        }
      ).KokomAndroid;
      if (!native) return;
      const blob = await (await fetch(url)).arrayBuffer();
      native.saveFile(manifest.name, manifest.type, base64(new Uint8Array(blob)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save this file.');
    }
  }
  return (
    <div className="secure-attachment">
      {url ? (
        <>
          {manifest.type.startsWith('image/') ? (
            <img src={url} alt={manifest.name} loading="lazy" />
          ) : manifest.type.startsWith('audio/') ? (
            <audio src={url} controls preload="metadata" />
          ) : manifest.type.startsWith('video/') ? (
            <video src={url} controls preload="metadata" playsInline />
          ) : null}
          <a
            href={url}
            download={manifest.name}
            onClick={(e) => {
              if ((window as Window & { KokomAndroid?: unknown }).KokomAndroid) {
                e.preventDefault();
                void saveNative();
              }
            }}
          >
            <Icon name="attach" size={16} />
            {manifest.name} · Save
          </a>
        </>
      ) : (
        <button className="secure-file" disabled={busy} onClick={() => void open()}>
          <Icon name="attach" size={18} />
          <span>
            {manifest.name}
            <small>
              {busy ? 'Decrypting…' : `${Math.ceil(manifest.size / 1024)} KB · Open encrypted file`}
            </small>
          </span>
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
