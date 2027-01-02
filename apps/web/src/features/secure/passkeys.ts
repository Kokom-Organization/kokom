import type { SecureApi } from './api.tsx';
const encode = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const decode = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
type PrfResult = { prf?: { results?: { first: ArrayBuffer } } };
async function wrappingKey(uid: string, output: ArrayBuffer) {
  const input = await crypto.subtle.importKey('raw', output, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new TextEncoder().encode(uid),
      info: new TextEncoder().encode(`kokom-chat-restore:${location.origin}`),
    },
    input,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
async function assertion(credential: Uint8Array, salt: Uint8Array) {
  const result = (await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: new Uint8Array(credential) }],
      userVerification: 'required',
      timeout: 60000,
      extensions: {
        prf: { eval: { first: new Uint8Array(salt) } },
      } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  const output = (result?.getClientExtensionResults() as PrfResult | undefined)?.prf?.results
    ?.first;
  if (!output)
    throw new Error(
      'This passkey provider does not support encrypted recovery. Use your recovery secret.',
    );
  return output;
}
export async function registerPasskey(uid: string, secret: string, api: SecureApi) {
  if (!window.PublicKeyCredential)
    throw new Error('Restore passkeys are unavailable in this browser. Keep your recovery secret.');
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'Kokom chat recovery', id: location.hostname },
      user: {
        id: new TextEncoder().encode(uid),
        name: `kokom-${uid}`,
        displayName: 'Kokom chat recovery',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      timeout: 60000,
      attestation: 'none',
      extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error('Passkey creation was cancelled.');
  const output =
    (credential.getClientExtensionResults() as PrfResult).prf?.results?.first ??
    (await assertion(new Uint8Array(credential.rawId), salt));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(uid) },
    await wrappingKey(uid, output),
    new TextEncoder().encode(secret),
  );
  await api.savePasskey(encode(credential.rawId), {
    salt: encode(salt),
    iv: encode(iv),
    bytes: encode(bytes),
    origin: location.origin,
  });
}
export async function restorePasskey(uid: string, api: SecureApi) {
  const list = (await api.passkeys()).filter((p) => p.envelope.origin === location.origin);
  if (!list.length)
    throw new Error(
      'No restore passkey is registered for this origin. Use the recovery secret from your original device.',
    );
  const restored = list[0];
  const output = await assertion(decode(restored.credential), decode(restored.envelope.salt));
  const plain = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: decode(restored.envelope.iv),
      additionalData: new TextEncoder().encode(uid),
    },
    await wrappingKey(uid, output),
    decode(restored.envelope.bytes),
  );
  return new TextDecoder().decode(plain);
}
