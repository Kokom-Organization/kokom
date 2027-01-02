-- New encrypted conversations are additive. Existing group chat and financial data stay intact.
CREATE TABLE secure_identities (
  user_id TEXT PRIMARY KEY,
  public_key TEXT NOT NULL CHECK (length(public_key) BETWEEN 100 AND 65536),
  protected_key TEXT NOT NULL CHECK (length(protected_key) BETWEEN 100 AND 65536),
  fingerprint TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE secure_directs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  a TEXT NOT NULL,
  b TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(a,b), CHECK(a < b)
);
CREATE INDEX secure_direct_peer ON secure_directs(b);
CREATE TABLE secure_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  client_id UUID NOT NULL,
  envelope JSONB,
  attachment BYTEA,
  digest TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(room_id,sender_id,client_id),
  CHECK(octet_length(attachment) <= 9000000)
);
CREATE INDEX secure_message_history ON secure_messages(room_id,created_at DESC,id DESC);
CREATE TABLE secure_receipts (
  message_id UUID REFERENCES secure_messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  PRIMARY KEY(message_id,user_id)
);
CREATE INDEX secure_unread ON secure_receipts(user_id,message_id) WHERE read_at IS NULL;
CREATE TABLE secure_hidden (
  message_id UUID REFERENCES secure_messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  PRIMARY KEY(message_id,user_id)
);
CREATE TABLE secure_tickets (
  digest TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX secure_tickets_owner ON secure_tickets(user_id);
CREATE TABLE secure_push_keys (id BOOLEAN PRIMARY KEY DEFAULT true CHECK(id), pair JSONB NOT NULL);
CREATE TABLE secure_push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  keys JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX secure_push_owner ON secure_push_subscriptions(user_id);
