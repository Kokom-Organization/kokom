CREATE TABLE secure_passkeys (
  user_id TEXT NOT NULL,
  credential TEXT NOT NULL,
  envelope JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,credential)
);
