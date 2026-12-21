ALTER TABLE "notification_outbox"
ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX "notification_outbox_pending_idx"
ON "notification_outbox" ("next_attempt_at", "created_at") WHERE "sent_at" IS NULL;
