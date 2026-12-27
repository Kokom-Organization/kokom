ALTER TABLE "chat_messages" ADD COLUMN "shared_data" JSONB;
ALTER TABLE "chat_messages" DROP CONSTRAINT "chat_messages_payload_check";
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_payload_check" CHECK (
  ("kind" = 'TEXT' AND "shared_data" IS NULL AND "text" IS NOT NULL AND char_length("text") BETWEEN 1 AND 4000 AND "voice_data" IS NULL AND "voice_mime_type" IS NULL AND "voice_duration_ms" IS NULL AND "voice_size_bytes" IS NULL)
  OR
  ("kind" = 'VOICE' AND "shared_data" IS NULL AND "text" IS NULL AND "voice_data" IS NOT NULL AND "voice_mime_type" IS NOT NULL AND "voice_duration_ms" IS NOT NULL AND "voice_size_bytes" IS NOT NULL AND "voice_mime_type" IN ('audio/webm', 'audio/ogg', 'audio/mp4') AND "voice_duration_ms" BETWEEN 1 AND 120000 AND "voice_size_bytes" BETWEEN 1 AND 1000000 AND octet_length("voice_data") = "voice_size_bytes")
  OR
  ("kind" IN ('PHOTO', 'EXPENSE', 'EVENT', 'LOCATION') AND "text" IS NULL AND "voice_data" IS NULL AND "voice_mime_type" IS NULL AND "voice_duration_ms" IS NULL AND "voice_size_bytes" IS NULL AND "shared_data" IS NOT NULL AND jsonb_typeof("shared_data") = 'object' AND "shared_data" ? 'id' AND "shared_data" ? 'title')
);
CREATE INDEX "chat_messages_group_id_kind_created_at_id_idx" ON "chat_messages"("group_id", "kind", "created_at" DESC, "id" DESC);
