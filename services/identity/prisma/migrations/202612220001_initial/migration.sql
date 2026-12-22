-- Baseline: Identity block in docs/database/template.sql.
BEGIN;
CREATE SCHEMA IF NOT EXISTS "identity";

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
    user_id uuid NOT NULL REFERENCES "identity".users(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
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
    rule_id uuid NOT NULL REFERENCES "identity".rules(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    old_value jsonb,
    new_value jsonb NOT NULL,
    changed_by uuid NOT NULL REFERENCES "identity".users(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    changed_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON "identity".rule_history (rule_id, changed_at);

CREATE TABLE "identity".reports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_id uuid NOT NULL REFERENCES "identity".users(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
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
    actor_id uuid REFERENCES "identity".users(id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    action text NOT NULL,
    entity text NOT NULL,
    entity_id text NOT NULL,
    details jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON "identity".audit_logs (actor_id, created_at);

COMMIT;
