-- Kokom v0.3 review template for a NEW scratch database only.
-- Each block runs independently. Use service-specific Prisma migrations for deployment.
-- Application sets updated_at on every update. External identifiers are text.

-- M1 / identity
BEGIN;
CREATE SCHEMA "identity";

CREATE TABLE "identity".users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL,
    phone text,
    password_hash text NOT NULL,
    name text NOT NULL,
    date_of_birth date NOT NULL,
    region text,
    organization text,
    role text NOT NULL CHECK (role IN ('USER', 'ADMIN')),
    status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (email),
    UNIQUE (phone)
);

CREATE TABLE "identity".refresh_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES "identity".users(id),
    token_hash text NOT NULL,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (token_hash)
);
CREATE INDEX ON "identity".refresh_tokens (user_id);

CREATE TABLE "identity".signing_keys (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kid text NOT NULL,
    public_pem text NOT NULL,
    retired_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (kid)
);

CREATE TABLE "identity".rules (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    key text NOT NULL,
    value jsonb NOT NULL,
    scope text NOT NULL CHECK (scope IN ('GLOBAL', 'REGION', 'ORGANIZATION')),
    scope_value text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (key, scope, scope_value),
    CHECK ((scope = 'GLOBAL') = (scope_value = ''))
);

CREATE TABLE "identity".rule_history (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    rule_id uuid NOT NULL REFERENCES "identity".rules(id),
    old_value jsonb,
    new_value jsonb NOT NULL,
    changed_by uuid NOT NULL REFERENCES "identity".users(id),
    changed_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON "identity".rule_history (rule_id, changed_at);

CREATE TABLE "identity".reports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_id uuid NOT NULL REFERENCES "identity".users(id),
    target_type text NOT NULL CHECK (target_type IN ('USER', 'GROUP', 'PHOTO')),
    target_id text NOT NULL,
    reason text NOT NULL,
    status text NOT NULL CHECK (status IN ('OPEN', 'REVIEWING', 'RESOLVED', 'DISMISSED')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON "identity".reports (status, created_at);

CREATE TABLE "identity".audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id uuid REFERENCES "identity".users(id),
    action text NOT NULL,
    entity text NOT NULL,
    entity_id text NOT NULL,
    details jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON "identity".audit_logs (actor_id, created_at);

COMMIT;

-- M1 / location
BEGIN;
CREATE SCHEMA "location";

CREATE TABLE "location".location_shares (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id text NOT NULL,
    user_id text NOT NULL,
    started_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    stopped_at timestamptz,
    last_lat double precision,
    last_lng double precision,
    last_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (group_id, user_id),
    CHECK (expires_at > started_at),
    CHECK (last_lat BETWEEN -90 AND 90 AND last_lng BETWEEN -180 AND 180),
    CHECK (num_nonnulls(last_lat, last_lng, last_at) IN (0, 3))
);

CREATE TABLE "location".pins (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id text NOT NULL,
    created_by text NOT NULL,
    lat double precision NOT NULL,
    lng double precision NOT NULL,
    note text,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180)
);
CREATE INDEX ON "location".pins (group_id, expires_at);

COMMIT;

-- M2 / group
BEGIN;
CREATE SCHEMA "group";

CREATE TABLE "group".groups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    owner_id text NOT NULL,
    disbanded_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "group".memberships (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id uuid NOT NULL REFERENCES "group".groups(id),
    user_id text NOT NULL,
    role text NOT NULL CHECK (role IN ('MEMBER', 'OWNER')),
    joined_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (group_id, user_id)
);
CREATE INDEX ON "group".memberships (user_id, group_id);
CREATE UNIQUE INDEX ON "group".memberships (group_id) WHERE role = 'OWNER';

CREATE TABLE "group".invites (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id uuid NOT NULL REFERENCES "group".groups(id),
    token text NOT NULL,
    created_by text NOT NULL,
    email text,
    phone text,
    expires_at timestamptz NOT NULL,
    max_uses int NOT NULL,
    use_count int NOT NULL DEFAULT 0,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (token),
    CHECK (max_uses > 0 AND use_count BETWEEN 0 AND max_uses)
);
CREATE INDEX ON "group".invites (group_id);

CREATE TABLE "group".notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id text NOT NULL,
    group_id uuid REFERENCES "group".groups(id),
    title text NOT NULL,
    body text NOT NULL,
    read_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON "group".notifications (user_id, created_at DESC);

CREATE TABLE "group".photos (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id uuid NOT NULL REFERENCES "group".groups(id),
    uploader_id text NOT NULL,
    object_key text NOT NULL,
    thumbnail_key text,
    mime_type text NOT NULL,
    size_bytes bigint NOT NULL,
    deleted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (object_key),
    CHECK (size_bytes > 0)
);
CREATE INDEX ON "group".photos (group_id, created_at DESC);

COMMIT;

-- M2 / event
BEGIN;
CREATE SCHEMA "event";

CREATE TABLE "event".events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id text NOT NULL,
    created_by text NOT NULL,
    title text NOT NULL,
    description text,
    place text,
    starts_at timestamptz NOT NULL,
    canceled_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON "event".events (group_id, starts_at);

CREATE TABLE "event".rsvps (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL REFERENCES "event".events(id),
    user_id text NOT NULL,
    status text NOT NULL CHECK (status IN ('YES', 'NO', 'MAYBE')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (event_id, user_id)
);

CREATE TABLE "event".reminders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL REFERENCES "event".events(id),
    remind_at timestamptz NOT NULL,
    sent_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON "event".reminders (remind_at) WHERE sent_at IS NULL;

COMMIT;

-- M3 / expense
BEGIN;
CREATE SCHEMA "expense";

CREATE TABLE "expense".expenses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id text NOT NULL,
    paid_by text NOT NULL,
    description text NOT NULL,
    total_cents bigint NOT NULL,
    split_mode text NOT NULL CHECK (split_mode IN ('EQUAL', 'AMOUNT', 'PERCENTAGE')),
    deleted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (total_cents > 0)
);
CREATE INDEX ON "expense".expenses (group_id, created_at DESC);

CREATE TABLE "expense".expense_splits (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    expense_id uuid NOT NULL REFERENCES "expense".expenses(id),
    user_id text NOT NULL,
    share_cents bigint NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (expense_id, user_id),
    CHECK (share_cents >= 0)
);

CREATE TABLE "expense".expense_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    expense_id uuid NOT NULL REFERENCES "expense".expenses(id),
    snapshot jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON "expense".expense_revisions (expense_id, created_at);

CREATE TABLE "expense".settlements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id text NOT NULL,
    from_user text NOT NULL,
    to_user text NOT NULL,
    amount_cents bigint NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (amount_cents > 0 AND from_user <> to_user)
);
CREATE INDEX ON "expense".settlements (group_id, created_at);

COMMIT;

-- M3 / call
BEGIN;
CREATE SCHEMA "call";

CREATE TABLE "call".calls (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id text NOT NULL,
    initiator_id text NOT NULL,
    event_id text,
    room_name text NOT NULL,
    status text NOT NULL CHECK (status IN ('RINGING', 'ACTIVE', 'ENDED')),
    started_at timestamptz,
    ended_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (room_name),
    CHECK (ended_at >= started_at),
    CHECK ((status = 'ENDED') = (ended_at IS NOT NULL))
);
CREATE INDEX ON "call".calls (group_id, created_at DESC);

CREATE TABLE "call".call_participants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    call_id uuid NOT NULL REFERENCES "call".calls(id),
    user_id text NOT NULL,
    joined_at timestamptz NOT NULL,
    left_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (left_at >= joined_at)
);
CREATE UNIQUE INDEX ON "call".call_participants (call_id, user_id) WHERE left_at IS NULL;

COMMIT;
