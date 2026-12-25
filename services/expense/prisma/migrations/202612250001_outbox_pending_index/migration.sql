CREATE INDEX "notification_outbox_pending_due" ON "notification_outbox" ("next_attempt_at", "created_at") WHERE "sent_at" IS NULL;
