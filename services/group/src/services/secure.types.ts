export type SecureAudience = {
  avatarUrl?: string | null;
  userId: string;
  name: string;
  publicKey: string | null;
  fingerprint: string | null;
};
export type SecureEnvelope = {
  version: 1;
  recipients: Array<{ userId: string; fingerprint: string }>;
  ciphertext: string;
};
export type SecureSend = { clientId: string; envelope: SecureEnvelope; attachment?: string };
export type SecureRecord = {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  clientId: string;
  envelope: SecureEnvelope | null;
  createdAt: string;
  deletedAt: string | null;
  recipients: number;
  delivered: number;
  seen: number;
  hasAttachment: boolean;
};
