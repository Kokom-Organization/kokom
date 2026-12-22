# M1-SH-01 contract clarification request

Status: **Proposed for M2 and M3 review.** The decisions below are not approved contracts. Do not
generate migrations or clients, publish package exports, or change the gateway based on this request.

## Keep the defined contracts

- Identity stays on HTTP `4001` and gRPC `5001`; Location stays on HTTP `4002` and gRPC `5002`.
- Publish `proto/identity/v1/identity.proto` exactly as specified in Section 7. The `GetEffectiveRules`
  subset in `services/expense/src/integrations/identity.proto` already matches it. Use the standard
  gRPC health service for Location on `5002`; do not add a Location business RPC or clone the health
  proto. Section 6's diagram says `GetPublicKey`; its steps and Section 7 say `GetPublicKeys`.
  Use the plural form in the contract and correct the diagram separately.
- Keep the Section 8 error envelope, paging shape, and names. Keep the Section 9 rule keys, cache
  keys, and channels. Do not adopt placeholder rule defaults as approved values.

## 1. Database baseline and Identity wire mapping

**Why:** Section 9 lists main columns, not all their types, nullability, or constraints.
`docs/database/template.sql` proposes those choices. `docs/database/product-decisions.md` adds an
Identity deletion policy that requires a status not listed in the PDF and conflicts with the draft
SQL's required profile and credential fields. We need one approved baseline before writing Prisma
models or exposing the same values in OpenAPI and proto.

**Proposal:** Adopt the M1 blocks in `docs/database/template.sql` as the baseline for types,
nullability, timestamp columns, constraints, and indexes. Retain local UUID foreign keys with
restricted deletion and external IDs as plain text. Use the template's non-null empty `scope_value`
for `GLOBAL`, and match `ORGANIZATION` before `REGION` before `GLOBAL`. Use PostgreSQL `date` for
`date_of_birth`, encoded as `YYYY-MM-DD` in HTTP and the existing proto string. For non-deleted user
records, encode missing `phone`, `region`, and `organization` as HTTP `null` and proto empty strings.
Never expose `password_hash` or `token_hash` in a response. Normalize email by trimming and
lowercasing before storage, uniqueness checks, and login lookup.

Review the deletion divergence explicitly: amend Section 9 to allow `DELETED` and nullable
`email`, `password_hash`, `name`, and `date_of_birth`, keeping profile and credential column names.
On deletion, keep the user ID and local references, clear all six profile fields (`email`, `phone`,
`name`, `date_of_birth`, `region`, `organization`) and the password hash, and revoke refresh tokens.
Return `NOT_FOUND` from `GetUser` for deleted IDs and omit deleted or unknown IDs from `GetUsers`;
do not return an anonymized user as if it were active. Until the amendment is approved, do not add
`DELETED` to the schema or wire types.

**Review:** M1, M2 (user lookups), and M3 (Expense history); `docs/database/`, both M1 Prisma schemas,
`proto/identity/v1/identity.proto` (semantics only), and `openapi/openapi.yaml`.

## 2. Gateway and HTTP payloads

**Why:** Section 8 lists `DELETE /api/pins/{id}` under Location but omits `/api/pins/*` from the
gateway table. The same section leaves required fields, success codes, and response bodies open on
multiple routes. This blocks a useful OpenAPI client: it would otherwise have to guess what to send
and what the server returns.

**Proposal:** Route `/api/pins/{id}` to Location `4002` without renaming the route. Use the following
HTTP shapes as the starting point for a reviewed `openapi/openapi.yaml` diff. JSON properties in
request bodies are required unless marked optional. Use UUIDs for resource IDs, UTC ISO timestamps
for instants, and Section 8's error envelope for failures.

| Existing operation             | Proposed request and success response                                                                                                                                                                                                                                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Signup                         | `{ name, email, password, dateOfBirth }`; `201` with the same user DTO as `/api/auth/me`, without tokens                                                                                                                                                                                                                                                     |
| Login and refresh              | Login `{ email, password }`; refresh `{ refreshToken }`; each returns `200 { accessToken, refreshToken, user }`                                                                                                                                                                                                                                              |
| Logout                         | `{ refreshToken }` with bearer authentication; `204`                                                                                                                                                                                                                                                                                                         |
| Current user and profile edit  | `200` with `{ id, name, email, phone, dateOfBirth, region, organization, role, status }`; PATCH accepts a nonempty subset of `{ name, phone }`, with `phone: null` clearing it                                                                                                                                                                               |
| JWKS and effective rules       | JWKS `200` with a standard public JWK Set; effective rules `200 { values }` with decoded JSON integers and booleans (only gRPC uses JSON-encoded strings)                                                                                                                                                                                                    |
| Reports                        | Create with `{ targetType, targetId, reason }`, where `targetType` is `USER`, `GROUP`, or `PHOTO`; `201` returns `{ id, reporterId, targetType, targetId, reason, status, createdAt, updatedAt }`; admin PATCH accepts `{ status }` and returns that report at `200`                                                                                         |
| Admin users                    | GET uses Section 8 paging over user DTOs, excluding deleted users; suspend and delete return `204`                                                                                                                                                                                                                                                           |
| Admin rules and history        | GET uses Section 8 paging over `{ id, key, value, scope, scopeValue, createdAt, updatedAt }`, with optional `scope` and `scopeValue` query filters; PUT upserts one `{ key, value, scope, scopeValue }` and returns that rule at `200`; history GET pages over `{ id, ruleId, oldValue, newValue, changedBy, changedAt, createdAt }`, with optional `ruleId` |
| Admin reports and audit        | GET uses Section 8 paging over report DTOs and `{ id, actorId, action, entity, entityId, details, createdAt }`, respectively                                                                                                                                                                                                                                 |
| Start and stop sharing         | Start with `{ durationMinutes }`, a positive integer, and return `200 { startedAt, expiresAt }`; stop returns `204`                                                                                                                                                                                                                                          |
| Write and read latest position | PUT `{ lat, lng }` returns `204`; GET uses Section 8 paging over `{ userId, lat, lng, lastUpdated }`, with `lastUpdated` from `last_at`. Omit shares without coordinates and stopped or expired shares                                                                                                                                                       |
| Pins                           | Create with `{ lat, lng, expiresAt }` and optional `note`; `201` returns `{ id, groupId, createdBy, lat, lng, note, expiresAt, createdAt, updatedAt }`; GET pages over the same DTO and excludes expired pins. Pin creator or group owner may delete; `204`                                                                                                  |

**Additional Location decisions:** Adopt one reusable share row per `(group_id, user_id)` as in the
SQL draft; restarting clears all `last_*` fields. Require latitude in `[-90, 90]`, longitude in
`[-180, 180]`, and future pin expiry. Proposed v1 limits: at most 1,440 minutes for a share or pin
and at most one accepted position update per second per group/user (`429 RATE_LIMITED` beyond it).
Apply the cleanup window in `docs/database/product-decisions.md`. Confirm with M2 how removal and
disbanding cut off access for already connected sockets. Do not infer a new Group RPC from this task.

**Realtime proposal:** Document the existing socket paths separately from HTTP DTOs. Confirm whether
`/ws/rules` and `/ws/location` are Socket.IO transport paths; propose that they are, retaining the
specified `groupId` query on Location. Propose handshake `auth.accessToken`, membership checks before
subscribing and before delivering location updates, and a separate reviewed event contract covering
event names, message shapes, and resync after a disconnect. Do not treat an HTTP OpenAPI operation
as the event contract.

**Review:** M1, M2 (group permission decisions), and M3 (gateway and web consumers);
`openapi/openapi.yaml`, `gateway/`, and the planned realtime contract notes.

## 3. v0 package signatures and failure behavior

**Why:** Sections 3 and 4 name four functions but do not fix their TypeScript parameter and return
types. They mention a JWKS cache, a gRPC interceptor, and Valkey invalidation without saying which
pieces are public, who owns startup, or how failures reach callers. Existing Expense adapters are
local implementations, not stable exports.

**Proposal:** Use named ESM exports. Keep cache clients and invalidation listeners internal; do not
export them as part of v0. Use Express 5 `RequestHandler` for middleware, and let the shared error
handler produce the Section 8 response rather than sending errors directly from each package.

| Package              | Proposed v0 public signatures and types                                                                                                                                                                                                                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@kokom/auth-verify` | `requireAuth(): RequestHandler`; `requireRole(role: Role): RequestHandler`; `Role = 'USER' \| 'ADMIN'`; `AuthenticatedUser = { id: string; role: Role; region: string \| null; organization: string \| null }`; `req.user?: AuthenticatedUser`                                                                                                       |
| `@kokom/rules`       | `rules.get(user: AuthenticatedUser, key: K): Promise<RuleValues[K]>` for `K extends RuleKey`; `requireFeature(key: FeatureKey): RequestHandler`; `RuleValues` maps the Section 9 keys to `boolean` or `number` (integer values validated at runtime); `RuleKey = keyof RuleValues`; `FeatureKey` is the subset of `RuleKey` starting with `feature.` |

`requireRole` returns `UNAUTHORIZED` without a verified user and `FORBIDDEN` on a role mismatch.
Do not fall back to placeholder defaults on a missing or malformed rule or an upstream failure:
fail closed with `INTERNAL`; a confirmed `false` feature yields `FEATURE_DISABLED`. v0 must not
install permissive auth or feature middleware in runnable services. For the gRPC integration,
propose that `@kokom/grpc` own the interceptor and forwarding; M1 and M2 must agree on the
verification hook signature and startup/cache-warming ownership before exposing either one.
Confirm how null scope parts and special characters are represented in `rules:eff:{region}:{organization}`
before implementing the cache; do not introduce alternate keys in v0.

**Review:** M1, M2 (`@kokom/grpc`), and M3 (`@kokom/common`, `@kokom/testing`, and Expense).
Review alongside the shared package manifests and export definitions, and coordinate proto
generation with M2 and lint/breaking checks with M3. The shared packages are placeholders in this
checkout; do not create local duplicates of them to bypass that dependency.
