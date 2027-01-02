export type Audience = {
  avatarUrl?: string | null;
  userId: string;
  name: string;
  publicKey: string | null;
  fingerprint: string | null;
};
export type Envelope = {
  version: 1;
  recipients: Array<{ userId: string; fingerprint: string }>;
  ciphertext: string;
};
export type SecureMessage = {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  clientId: string;
  envelope: Envelope | null;
  createdAt: string;
  deletedAt: string | null;
  recipients: number;
  delivered: number;
  seen: number;
  hasAttachment: boolean;
};
export type SecureDraft = { clientId: string; envelope: Envelope; attachment?: string };
export type Identity = {
  publicKey: string | null;
  protectedKey: string | null;
  fingerprint: string | null;
};
export type PlainMessage = {
  roomId: string;
  senderId: string;
  clientId: string;
  text: string;
  file?: { name: string; type: string; size: number; hash: string };
};
