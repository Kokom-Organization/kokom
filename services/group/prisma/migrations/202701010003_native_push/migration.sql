CREATE TABLE secure_native_push (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX secure_native_push_owner ON secure_native_push(user_id);
ALTER TABLE secure_tickets ADD COLUMN identity_authorization TEXT NOT NULL DEFAULT '';
