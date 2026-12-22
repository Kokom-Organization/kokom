-- Baseline: Location block in docs/database/template.sql.
BEGIN;
CREATE SCHEMA IF NOT EXISTS "location";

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
