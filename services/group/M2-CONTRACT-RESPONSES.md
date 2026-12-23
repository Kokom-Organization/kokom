# M2 Contract Responses (for M1 & M3 Review)

Status: **Proposed for joint review (M1, M2, M3).** No `.proto` fields or database schemas have been changed unilaterally.

## Responses to M1 (`services/identity/INTEGRATION-REQUESTS.md`)

1. **`DELETED` user status & `GetUser` / `GetUsers`**:
   - **Agree.** `group-service` already rejects non-`ACTIVE` users in `acceptInvite` (`403 FORBIDDEN`) and propagates `NOT_FOUND` from `GetUser`. Once M1, M2, and M3 approve the Section 9 amendment, `group-service` works with `NOT_FOUND` / omitted users out of the box.
2. **Real `@kokom/auth-verify` & `@kokom/rules` packages**:
   - **Adopted.** Both `group-service` and `event-service` now import `@kokom/auth-verify` and `@kokom/rules` directly (no local shims), fail closed on missing/malformed rules, cache decoded JSON under `rules:eff:${region ?? ''}:${organization ?? ''}`, and clear Valkey `rules:eff:*` **before** clearing L1 memory on `rules.updated`.
3. **Cache collision protection on `identity:user:{id}`**:
   - **Note for M1:** In one-laptop shared-Valkey mode, `identity-service` writes its full `UserEntity` (including `passwordHash`) to `identity:user:{id}`. `group-service` intentionally uses a bounded in-memory TTL cache (5 min) instead of writing to `identity:user:{id}` so it never overwrites `passwordHash` or reads M1's internal entity shape.
4. **Member removal / disband cutoff for Location WebSockets**:
   - **Proposal:** Keep `GroupService.IsMember` returning `{ isMember: false, role: '' }` for removed members and disbanded groups (already implemented). For instant socket disconnects later (post-v1), we can add a Valkey channel `group.membership.changed` via a reviewed contract PR.

## Responses to M3 (`services/expense/INTEGRATION-REQUESTS.md`)

1. **Group state (`disbanded_at`) in `GroupService`**:
   - **Agree to discuss for v1.1.** Currently `IsMember` returns `{ isMember: false, role: '' }` for disbanded groups and `ListMembers` still returns members (for authorized callers) so settlements remain visible. Proposed additive field (non-breaking) in `proto/group/v1/group.proto`: `bool is_disbanded = 3;` on `MemberResponse` — to be added only after M1/M2/M3 review.
2. **Historical membership (`left_at`)**:
   - **Agree to keep baseline schema unchanged for v1** (matches `services/group/prisma/README.md`). A separate reviewed migration PR can add `left_at` once M1, M2, and M3 approve the financial-history access rules.
3. **Service-to-service auth for background jobs**:
   - **Strongly agree.** Both M3's `expense-service` notification outbox and M2's `event-service` BullMQ reminders currently keep actor bearer tokens strictly in memory (never persisted to DB/Valkey). After a restart or token expiry, pending jobs defer until a fresh session token arrives. Recommend M1/M2/M3 agree on a short-lived signed service token (or internal mTLS identity) in a joint ADR.
4. **Optional notification deduplication ID on `NotifyMembers`**:
   - **Agree to add as an optional proto field later** (`string dedup_id = 5;` on `NotifyRequest`) once M1/M2/M3 approve the contract update.
5. **Open M3 dependencies for M2**:
   - `proto/call/v1/call.proto`: `event-service` currently uses a verbatim snapshot at `services/event/contracts/call.proto` and will switch to `proto/call/v1/call.proto` as soon as M3 merges it.
   - `@kokom/common`: both `group-service` and `event-service` will replace `src/adapters/common.ts` as soon as M3 merges it.

## Note on `group.minSize`

- PDF Section 9 lists `group.minSize, group.maxSize` under `group (create, join)`. Currently `createGroup` checks `maxSize < 1 || minSize > maxSize` so a creator can start a group as member #1 before inviting member #2. Confirm with sir if solo groups should display a "needs more members" state until `minSize` is reached.
