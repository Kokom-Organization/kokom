-- CreateTable
CREATE TABLE "calls" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "group_id" TEXT NOT NULL,
    "initiator_id" TEXT NOT NULL,
    "event_id" TEXT,
    "room_name" TEXT NOT NULL,
    "room_sid" TEXT,
    "video_enabled" BOOLEAN NOT NULL,
    "max_participants" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RINGING',
    "started_at" TIMESTAMPTZ(6),
    "ended_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "ring_notified_at" TIMESTAMPTZ(6),
    "room_deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "call_participants" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "call_id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "session_sid" TEXT NOT NULL,
    "joined_at" TIMESTAMPTZ(6) NOT NULL,
    "left_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "call_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "call_admissions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "call_id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "call_admissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_receipts" (
    "id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "calls_room_name_key" ON "calls"("room_name");

-- CreateIndex
CREATE INDEX "calls_group_id_created_at_idx" ON "calls"("group_id", "created_at");

-- CreateIndex
CREATE INDEX "calls_status_expires_at_idx" ON "calls"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "call_participants_session_sid_key" ON "call_participants"("session_sid");

-- CreateIndex
CREATE INDEX "call_participants_call_id_user_id_idx" ON "call_participants"("call_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "call_admissions_call_id_user_id_key" ON "call_admissions"("call_id", "user_id");

-- AddForeignKey
ALTER TABLE "call_participants" ADD CONSTRAINT "call_participants_call_id_fkey" FOREIGN KEY ("call_id") REFERENCES "calls"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_admissions" ADD CONSTRAINT "call_admissions_call_id_fkey" FOREIGN KEY ("call_id") REFERENCES "calls"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


CREATE UNIQUE INDEX calls_one_open_group ON calls(group_id) WHERE status <> 'ENDED';
CREATE UNIQUE INDEX call_one_open_session ON call_participants(call_id,user_id) WHERE left_at IS NULL;
ALTER TABLE calls ADD CONSTRAINT call_status_valid CHECK (status IN ('RINGING','ACTIVE','ENDED')),
 ADD CONSTRAINT call_end_consistent CHECK ((status = 'ENDED') = (ended_at IS NOT NULL)),
 ADD CONSTRAINT call_limits_valid CHECK (max_participants > 0 AND expires_at > created_at);
ALTER TABLE call_participants ADD CONSTRAINT attendance_time_valid CHECK (left_at IS NULL OR left_at >= joined_at);
