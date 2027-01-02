import * as pgp from 'openpgp';
import type { Audience, PlainMessage, SecureDraft, SecureMessage } from './types.ts';
export { type PrivateKey } from 'openpgp';
const allowed = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'video/mp4',
  'video/webm',
  'application/pdf',
]);
export async function generateIdentity(uid: string) {
  const passphrase =
    'KO-' +
    [...crypto.getRandomValues(new Uint8Array(24))]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('');
  const keys = await pgp.generateKey({
    type: 'ecc',
    curve: 'curve25519Legacy',
    userIDs: [{ name: uid }],
    passphrase,
  });
  const key = await unlockIdentity(uid, keys.privateKey, keys.publicKey, passphrase);
  return { publicKey: keys.publicKey, protectedKey: keys.privateKey, passphrase, key };
}
export async function unlockIdentity(
  uid: string,
  protectedKey: string,
  publicKey: string,
  passphrase: string,
) {
  const own = await pgp.readKey({ armoredKey: publicKey });
  if (own.isPrivate() || !own.getUserIDs().includes(uid))
    throw new Error('Chat identity does not match this account');
  const key = await pgp.decryptKey({
    privateKey: await pgp.readPrivateKey({ armoredKey: protectedKey }),
    passphrase,
  });
  if (key.getFingerprint() !== own.getFingerprint())
    throw new Error('Chat identity fingerprint does not match');
  return key;
}
export async function validatedKeys(audience: Audience[]) {
  return Promise.all(
    audience.map(async (person) => {
      if (!person.publicKey)
        throw new Error(`${person.name} needs to open encrypted chat once to set up their keys.`);
      const key = await pgp.readKey({ armoredKey: person.publicKey });
      if (
        key.isPrivate() ||
        key.getFingerprint() !== person.fingerprint ||
        !key.getUserIDs().includes(person.userId)
      )
        throw new Error(`Invalid chat identity for ${person.name}`);
      return key;
    }),
  );
}
export function base64(bytes: Uint8Array) {
  let result = '';
  for (let i = 0; i < bytes.length; i += 16384)
    result += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(result);
}
const digest = async (bytes: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('');
export async function seal(
  roomId: string,
  senderId: string,
  clientId: string,
  text: string,
  audience: Audience[],
  own: pgp.PrivateKey,
  file?: File,
): Promise<SecureDraft> {
  const encryptionKeys = await validatedKeys(audience);
  const plain: PlainMessage = { roomId, senderId, clientId, text };
  let attachment: Uint8Array | undefined;
  if (file) {
    if (
      !allowed.has(file.type) ||
      file.size > 8388608 ||
      !file.size ||
      /[\\/\x00-\x1f]/.test(file.name)
    )
      throw new Error('Choose an image, audio, video, or PDF file up to 8 MB.');
    attachment = new Uint8Array(
      await pgp.encrypt({
        message: await pgp.createMessage({ binary: new Uint8Array(await file.arrayBuffer()) }),
        encryptionKeys,
        signingKeys: own,
        format: 'binary',
      }),
    );
    plain.file = {
      name: file.name.slice(0, 150),
      type: file.type,
      size: file.size,
      hash: await digest(attachment),
    };
  }
  const ciphertext = await pgp.encrypt({
    message: await pgp.createMessage({ text: JSON.stringify(plain) }),
    encryptionKeys,
    signingKeys: own,
    format: 'armored',
  });
  return {
    clientId,
    envelope: {
      version: 1,
      recipients: audience.map((p) => ({ userId: p.userId, fingerprint: p.fingerprint! })),
      ciphertext,
    },
    ...(attachment ? { attachment: base64(attachment) } : {}),
  };
}
export async function reveal(
  message: SecureMessage,
  own: pgp.PrivateKey,
  sender: Audience,
): Promise<PlainMessage> {
  if (!message.envelope) throw new Error('Message was deleted');
  const [verificationKey] = await validatedKeys([sender]);
  const opened = await pgp.decrypt({
    message: await pgp.readMessage({ armoredMessage: message.envelope.ciphertext }),
    decryptionKeys: own,
    verificationKeys: verificationKey,
    expectSigned: true,
    config: { maxDecompressedMessageSize: 131072 },
  });
  if (!opened.signatures.length) throw new Error('Message signature is missing');
  await Promise.all(opened.signatures.map((s) => s.verified));
  const plain = JSON.parse(String(opened.data)) as PlainMessage;
  if (
    plain.roomId !== message.roomId ||
    plain.senderId !== message.senderId ||
    plain.clientId !== message.clientId ||
    typeof plain.text !== 'string' ||
    plain.text.length > 4000
  )
    throw new Error('The signed message belongs to a different conversation');
  if (
    plain.file &&
    (typeof plain.file.name !== 'string' ||
      !plain.file.name ||
      plain.file.name.length > 150 ||
      /[\\/\x00-\x1f]/.test(plain.file.name) ||
      !allowed.has(plain.file.type) ||
      !Number.isInteger(plain.file.size) ||
      plain.file.size < 1 ||
      plain.file.size > 8388608 ||
      !/^[a-f0-9]{64}$/.test(plain.file.hash))
  )
    throw new Error('The signed attachment metadata is invalid');
  return plain;
}
export async function openAttachment(
  bytes: Uint8Array,
  manifest: NonNullable<PlainMessage['file']>,
  own: pgp.PrivateKey,
  sender: Audience,
) {
  if ((await digest(bytes)) !== manifest.hash)
    throw new Error('Attachment does not match the signed message');
  const [verificationKey] = await validatedKeys([sender]);
  const opened = await pgp.decrypt({
    message: await pgp.readMessage({ binaryMessage: bytes }),
    decryptionKeys: own,
    verificationKeys: verificationKey,
    expectSigned: true,
    format: 'binary',
    config: { maxDecompressedMessageSize: 8388608 },
  });
  await Promise.all(opened.signatures.map((s) => s.verified));
  if (!allowed.has(manifest.type) || opened.data.length !== manifest.size)
    throw new Error('Invalid attachment metadata');
  return new Blob([new Uint8Array(opened.data)], { type: manifest.type });
}
