CREATE TABLE chat_message_receipts (
  message_id uuid NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  delivered_at timestamptz(3),
  read_at timestamptz(3),
  PRIMARY KEY (message_id, user_id),
  CHECK (read_at IS NULL OR delivered_at IS NOT NULL)
);
CREATE INDEX chat_message_receipts_user_id_message_id_idx ON chat_message_receipts(user_id, message_id);
-- Earlier messages have no receipt history. Current members who belonged to the
-- group when each message was created can acknowledge them from now on.
INSERT INTO chat_message_receipts(message_id, user_id)
SELECT m.id, s.user_id FROM chat_messages m JOIN memberships s ON s.group_id=m.group_id
WHERE s.user_id<>m.sender_id AND s.joined_at<=m.created_at;
