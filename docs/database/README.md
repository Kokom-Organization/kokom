# Kokom database design for M1, M2 and M3

Review draft based on [the project specification](../KOKOM-SPEC.pdf), sections 6–10. Open [template.sql](template.sql) for the 23 table definitions, constraints and indexes. Each service owns one PostgreSQL schema. Each laptop hosts its owner's two schemas during development.

## Ownership and relationships

Solid arrows show foreign keys from child to parent. Dashed arrows show selected external IDs. They describe data relationships, not the direction of gRPC calls.

```mermaid
flowchart LR
  subgraph I["M1 · identity"]
    refresh_tokens --> users
    reports --> users
    audit_logs --> users
    rule_history --> rules
    rule_history --> users
    signing_keys
  end
  subgraph L["M1 · location"]
    location_shares
    pins
  end
  subgraph G["M2 · group"]
    memberships --> groups
    invites --> groups
    notifications --> groups
    photos --> groups
  end
  subgraph E["M2 · event"]
    rsvps --> events
    reminders --> events
  end
  subgraph X["M3 · expense"]
    expense_splits --> expenses
    expense_revisions --> expenses
    settlements
  end
  subgraph C["M3 · call"]
    call_participants --> calls
  end
  memberships -. user_id .-> users
  groups -. owner_id .-> users
  location_shares -. group_id .-> groups
  pins -. group_id .-> groups
  events -. group_id .-> groups
  expenses -. group_id .-> groups
  expenses -. paid_by .-> users
  settlements -. group_id .-> groups
  calls -. group_id .-> groups
  calls -. event_id .-> events
```

## Integration contract

| Owner | Authoritative facts | How other services use them |
| --- | --- | --- |
| M1 Identity | Users, rules, public keys, moderation | GetUser, GetUsers, GetEffectiveRules, GetPublicKeys |
| M1 Location | Current sharing window, latest coordinates and pins | Group members read through the location API |
| M2 Group | Ownership, membership, invitations, notifications and photos | IsMember, ListMembers, NotifyMembers |
| M2 Event | Schedule, attendance and reminders | Event passes its ID to StartGroupCall |
| M3 Expense | Charges, shares, revisions and payments | Group members read balances through the expense API |
| M3 Call | LiveKit rooms and attendance | Event invokes StartGroupCall on Call |

Every local primary key is UUID. A reference inside the same service is a UUID foreign key. An ID issued by a different service is opaque text, even on the same laptop. For example, expense_splits.expense_id references expenses.id locally, while expense_splits.user_id comes from Identity. Never join another service's tables. Forward the caller's token in gRPC metadata where required. Call stores the optional event ID supplied by Event without calling back into Event.

## How to use the template

1. Review the proposals below before generating migrations. Section 9 supplies the table names and main fields. The SQL adds proposed types, nullability, defaults, indexes and checks.
2. For a scratch PostgreSQL database, use only the relevant block from BEGIN through COMMIT for each service. Each block expects a new schema and PostgreSQL with gen_random_uuid(). The whole file creates six schemas and is intended for an empty review database only.
3. Each owner maintains a separate prisma/schema.prisma and migration history under services/<service>. Map each connection to its own schema. Quote "group" in raw SQL. Give each runtime role access only to its own schema. The template does not provision roles or grants.
4. Keep timestamps in UTC and set updated_at on writes. Use Prisma migrations for deployment. Preserve partial indexes and checks in migration SQL. Do not apply both the template and migrations to the same database.

## Write rules to test together

| Service | Test and expected result |
| --- | --- |
| Identity | A duplicate rule for the same key and scope fails. A successful edit writes history in the same transaction. Store only public signing material and hashed refresh tokens. |
| Location | Restarting sharing clears the previous coordinates. Stopped or expired shares never appear in reads or live updates. |
| Group | Two users race for the last invite use. Lock and recheck invite usage and group capacity in PostgreSQL so only one succeeds. Transfer ownership and update both membership roles atomically. |
| Event | Changing an RSVP updates one row per event and user. A canceled event must not send queued reminders. |
| Expense | Split 10,000 cents into 3,334 + 3,333 + 3,333. Reject a mismatched sum before commit. Save the previous snapshot on edit and invalidate cached balances after commit. |
| Call | Duplicate join events cannot open two sessions for one user. A rejoin after leaving creates a new session. Check membership and participant capacity before issuing a token. |

For each member, balance equals amounts paid for active expenses minus allocated shares plus settlements sent minus settlements received. Positive means the member is owed money. All balances in a group must sum to zero. Derive balances from PostgreSQL and never use cached totals to authorize a write. Cross-row rules need service transactions or additional database enforcement.

## Working decisions

The eight product questions have working defaults in [product-decisions.md](product-decisions.md), chosen at M3's request. That document supersedes the overlapping open questions below and lists the required schema and contract additions. The SQL remains the original review baseline.

## Remaining implementation details

- **M1** — Confirm an empty scope_value for GLOBAL, email normalization and account deletion behavior. Local references currently prevent deletion of referenced users. Decide how to anonymize records while preserving audit history.
- **M1 and M2** — Confirm one reusable location share per group and user, coordinate cleanup on expiry, and how removal stops active sharing.
- **M2** — Confirm whether leaving deletes the membership row. The template assumes current membership only. Decide whether invite declines need their own history. Store a digest in the token column if the team adopts digest-based invite lookup.
- **M2 and M3** — Decide how former members can settle debts, and whether outstanding balances block disbanding. Group cannot query Expense tables directly. A new dependency needs contract review.
- **M3** — Confirm one currency per group, rounding order and whether original percentage inputs need persistence. The current contract stores final shares only. Decide whether to add a video flag and webhook event IDs for reliable call recovery.
- **All** — Agree on fixed test IDs and retry behavior for duplicate writes. Test with fake Identity and Group servers first, then repeat across laptops using the same IDs.
