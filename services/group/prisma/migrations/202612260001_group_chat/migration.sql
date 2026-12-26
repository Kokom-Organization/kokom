CREATE TABLE "chat_messages" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "group_id" UUID NOT NULL,
  "sender_id" TEXT NOT NULL,
  "sender_name" TEXT NOT NULL,
  "client_message_id" UUID NOT NULL,
  "kind" TEXT NOT NULL,
  "text" TEXT,
  "voice_data" BYTEA,
  "voice_mime_type" TEXT,
  "voice_duration_ms" INTEGER,
  "voice_size_bytes" INTEGER,
  "fingerprint" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chat_messages_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "chat_messages_payload_check" CHECK (
    ("kind" = 'TEXT' AND "text" IS NOT NULL AND char_length("text") BETWEEN 1 AND 4000 AND "voice_data" IS NULL AND "voice_mime_type" IS NULL AND "voice_duration_ms" IS NULL AND "voice_size_bytes" IS NULL)
    OR
    ("kind" = 'VOICE' AND "text" IS NULL AND "voice_data" IS NOT NULL AND "voice_mime_type" IS NOT NULL AND "voice_duration_ms" IS NOT NULL AND "voice_size_bytes" IS NOT NULL AND "voice_mime_type" IN ('audio/webm', 'audio/ogg', 'audio/mp4') AND "voice_duration_ms" BETWEEN 1 AND 120000 AND "voice_size_bytes" BETWEEN 1 AND 1000000 AND octet_length("voice_data") = "voice_size_bytes")
  )
);
CREATE UNIQUE INDEX "chat_messages_group_id_sender_id_client_message_id_key" ON "chat_messages"("group_id", "sender_id", "client_message_id");
CREATE INDEX "chat_messages_group_id_created_at_id_idx" ON "chat_messages"("group_id", "created_at" DESC, "id" DESC);
