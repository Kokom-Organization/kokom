-- AlterTable
ALTER TABLE "settlements" ADD COLUMN     "fingerprint" TEXT,
ADD COLUMN     "idempotency_key" TEXT;

-- CreateTable
CREATE TABLE "notification_outbox" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "group_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(6),

    CONSTRAINT "notification_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notification_outbox_sent_at_created_at_idx" ON "notification_outbox"("sent_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "settlements_group_id_from_user_idempotency_key_key" ON "settlements"("group_id", "from_user", "idempotency_key");
