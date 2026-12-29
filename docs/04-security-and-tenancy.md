# 4. Security and multi-tenancy

## 4.1 Three layers of tenant isolation

| Layer | Mechanism | Protects against |
|---|---|---|
| 1. Application | Every authenticated request runs inside its organisation's tenant context; services use the tenant-scoped client | Ordinary access paths |
| 2. Database (RLS) | PostgreSQL row-level security policies on every tenant table, keyed on `organisationId = sims_current_org()` | A forgotten `where` clause, a bug, an injected query |
| 3. Schema | Composite foreign keys `[parentId, organisationId]` | A row in one tenant referencing another tenant's record |

## 4.2 How row-level security works here

1. The API connects as **`sims_app`**: not the table owner, no superuser, no `BYPASSRLS`.
2. Each operation through `TenantPrismaService` runs in a short transaction that first
   executes `SELECT set_config('app.current_org', '<organisation id>', true)`.
3. Every policy compares the row's `organisationId` with that setting.
4. If the setting is missing, the comparison is NULL and **no rows are returned** — the
   system fails closed.
5. `true` makes the setting local to the transaction, so it never leaks to the next user
   of a pooled connection.

```ts
// Feature code — the organisation is implicit:
this.db.client.initiative.findMany({ where: { status: 'ACTIVE' } });

// Several writes that must succeed or fail together, and any raw SQL:
this.db.transaction(async (tx) => { ... });
```

Both throw `MissingTenantContextError` outside a tenant context rather than ever running
without one.

### Adding a new tenant table

Its migration must call `SELECT sims_enable_tenant_rls('"NewTable"');`. An automated test
fails if any table with an `organisationId` column lacks row-level security.

## 4.3 Sanctioned cross-tenant lookups

Two moments happen before any tenant is known. Each has one narrow, read-only
`SECURITY DEFINER` function with a pinned `search_path`; `sims_app` may execute them but not
change them.

| Function | Used when | Returns |
|---|---|---|
| `sims_auth_memberships(user_id)` | Sign-in, refresh, switching workspace | Only that user's memberships, with minimum organisation fields |
| `sims_invitation_by_token_hash(hash)` | Public accept-invitation page | One invitation matching the hash of a secret token |
| `sims_organisation_group(org)` | Administration → Group of companies (chapter 32) | The parent and subsidiaries of that organisation: id, name, slug, status, relation, created |
| `sims_group_elements(org)` | Linking a subsidiary's objectives to the group's (chapter 32.6) | The parent's non-archived plans and their elements: id, parent, depth, level, code, title. Nothing for a company with no parent |
| `sims_group_contributions(org)` | A parent's element detail, "Across the group" (chapter 32.6) | Its active subsidiaries' elements linked to its own: company, code, title, level and the stored scores and health |
| `sims_group_overview(org, now)` | The Group of companies page (chapter 32.7) | One row per company of the group — the holding company itself and its subsidiaries — with totals only: initiative counts and health, average progress, open risks and issues, budget and spend, the last locked cycle. Nothing for a subsidiary or a company alone |
| `sims_group_snapshots(org, at)` | Locking a cycle in a holding company: the group in its snapshot (chapter 22.2) | For each subsidiary, from its own latest locked snapshot up to that time: the cycle and lock time, initiative totals by health, average progress, and its objectives linked to the holding company's with their stored scores. Nothing for a subsidiary or a company alone |
| `sims_licence_usage(user_id, email)` | Checking the licence's limits (chapter 31) | Four numbers across the install: people, organisations, pending invitations, and whether that person is already counted |

The functions run as the table owner (the role that ran the migrations). Managed Postgres
services (Render, Neon, RDS, Cloud SQL) give no superuser and no `BYPASSRLS`, so the
`owner_lookup` policies let that owner role **read** `Membership`, `Organisation` and
`Invitation`. This adds nothing the owner could not already do, since it can switch row-level
security off. `sims_app` is a different role, so what it sees does not change (ADR-034). Any
new cross-tenant need gets its own function, reviewed the same way, and never a general
bypass. A new function that reads other tables needs an `owner_lookup` policy on them too.

## 4.4 Data integrity and audit

- **Append-only audit.** `UPDATE`, `DELETE` and `TRUNCATE` on `AuditEvent` are revoked from
  the application role; tested.
- **CHECK constraints** enforce invariants the API must never break (chapter 3).
- **Migration history** (`_prisma_migrations`) is not accessible to the application role.

## 4.5 Authentication and session security (summary)

Detailed in chapter 5.

- Passwords hashed with Argon2id (OWASP parameters). Wrong-password and unknown-email
  responses are identical in content and timing.
- Access tokens: 15-minute JWT (HS256, fixed algorithm, issuer and audience checked,
  claims validated).
- Refresh tokens: random, stored only as SHA-256 hashes, rotated on every use, replay
  revokes the whole sign-in, delivered only in an `httpOnly`, `SameSite=Strict` cookie
  limited to `/api/v1/auth`.
- Secure by default: every route requires authentication unless explicitly `@Public()`.

## 4.6 HTTP hardening

- Security headers via helmet; `X-Powered-By` removed.
- The one exception to the strict Content Security Policy is the API reference page
  (`/api/docs`, off in production): it may load one pinned, integrity-checked script from
  jsdelivr, with a per-request nonce (ADR-024).
- CORS limited to configured origins, with credentials.
- Rate limiting per client IP: 300 requests/minute overall, 10/minute on sign-in, sign-up
  and refresh (both configurable). `429` responses include `Retry-After`.
- Errors never leak internals: unexpected errors return a generic message plus a
  `requestId` that support can trace in the logs.
- `TRUST_PROXY` must be set to the number of proxies in front of the API so client IPs
  (rate limits, audit) are correct.

## 4.7 Roles and permissions

Role checks (`@Roles(...)`) answer "may this kind of user call this endpoint?". Record-level
rules — owner, sponsor, sensitive initiatives, Internal Audit read-only — are enforced in
services as each module is built.

## 4.8 Foreign keys bypass row-level security

PostgreSQL checks foreign keys without applying row-level security. For relations that use
composite tenant keys (chapter 3) this is harmless — the key itself includes the
organisation. But **optional person references** (owner, sponsor, assignee…) are plain
foreign keys to `Membership`, so a request could otherwise point them at another tenant's
member and the database would accept it.

Rule: every write that sets a membership id validates it first with
`assertActiveMembers(tx, { ownerId, sponsorId })`, which reads through row-level security
(other tenants' members are invisible) and requires the member to be active. Tested:
an owner id from another organisation is rejected with `400`. Work given to someone
invited (`assigneeInvitationId`, `ownerInvitationId`, ADR-040) is checked the same way by
`assertPendingInvitations`: the invitation must be visible, pending and unexpired.

## 4.9 Secrets

| Secret | Where | Notes |
|---|---|---|
| `JWT_ACCESS_SECRET` | Environment | ≥ 32 characters; generate with `openssl rand -base64 48`; different per environment |
| Database passwords | Environment | Separate owner (migrations) and app (runtime) roles |

`.env` files are never committed; `.env.example` documents every variable.
