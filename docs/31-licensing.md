# 31. Licensing

One SIMS licence covers a whole **install**: every organisation (company) on it, and everyone
with access to any of them (slice 55, ADR-068). The same build serves every customer. What
differs is where it runs (the vendor's hosted service, or a customer's own servers) and what
its licence says.

A licence is a small text file signed by the vendor. Each build carries the vendor's public
keys and checks the signature itself, offline. An install therefore needs no internet
connection to be licensed, and changing a word of a licence breaks it.

## 31.1 What a licence says

| Term | Meaning |
|---|---|
| Licence number | `SIMS-<year>-<8 hex>`, unique per licence issued; quoted on renewals |
| Licensed to | The customer, e.g. "Acme Holdings Ltd" |
| Kind | `PAID`, or `COMPLIMENTARY` (given free, e.g. the vendor's own employer) |
| People | People with an active membership in any organisation on the install, or unlimited |
| Companies | Organisations on the install that are not closed, or unlimited |
| Issued on / Valid until | Calendar days (UTC); valid until can be "no end date" |

The file looks like this:

```text
-----BEGIN SIMS LICENCE-----
eyJmb3JtYXQiOjEsImlkIjoiU0lNUy0yMDI2LTFBMkIzQzREIiwia2V5SWQiOiIx…
…the terms as base64url JSON, a dot, then the Ed25519 signature…
-----END SIMS LICENCE-----
```

Text around the markers, line breaks and spaces are ignored, so a licence pasted from an
email still works.

## 31.2 Where an install stands

| State | When | What people see | Changes |
|---|---|---|---|
| Trial | No licence, within 30 days of the install's first start | Administrators: days left, a link to install one | Allowed |
| Active | Licensed, more than 30 days to go (or no end date) | Nothing | Allowed |
| Ending soon | Licensed, the last day within 30 days | Administrators: the end date | Allowed |
| Grace | Up to 14 days after the last day | Everyone: when SIMS becomes read-only | Allowed |
| Read-only | After the trial, or after the grace period | Everyone: read-only, ask an administrator | Refused (`403 LICENCE_READ_ONLY`) |

While read-only, everything can still be seen. Signing in and out, switching organisation,
passwords, email confirmation and **installing a licence** still work, so the way out stays
open. Reminder emails pause. Installing a valid licence ends read-only at once.

The trial runs from the day the install first started: the `Installation` row (31.5) is
created by the migration on upgrade, or on first start of a new install.

## 31.3 Limits

| When | Check | Refusal |
|---|---|---|
| Inviting someone | Not already counted, and people + pending invitations < the limit. Inviting the same person again takes no second place | `409 LICENCE_USER_LIMIT` |
| Accepting an invitation | Not already counted, and people < the limit | `409 LICENCE_USER_LIMIT` |
| Restoring someone's access (Users & roles) | As accepting | `409 LICENCE_USER_LIMIT` |
| Signing up a new organisation | Companies < the limit, and a place for its first person | `409 LICENCE_ORGANISATION_LIMIT` |
| Installing a licence | It allows at least the people and companies there now | `409 LICENCE_TOO_SMALL` |

Someone who belongs to several organisations counts once. The per-organisation plan seats
for the hosted service (`Subscription`, chapter 5) still apply on top.

## 31.4 Where the licence comes from

1. **Server settings** (first): `SIMS_LICENCE` holds the licence text, or `SIMS_LICENCE_FILE`
   the path of the file. Administration then shows it but cannot replace it
   (`409 LICENCE_FROM_SETTINGS`). Suits installs run by an IT team, and the vendor's own
   hosted service.
2. **Administration → Licence**: a system administrator chooses the `.sims-licence` file or
   pastes its text. Stored in the `Installation` row; recorded in the installer's audit log
   as `LICENCE_INSTALLED`.

A licence that does not check out (`MALFORMED`, `UNKNOWN_KEY`, `BAD_SIGNATURE`) is shown as a
problem in Administration, and the trial applies. The licence is looked up again at most
every 30 seconds.

## 31.5 How it is built

| Part | Where |
|---|---|
| The file format: sign, check, key ids | `apps/server/src/domain/licensing/licence-codec.ts` (no relative imports, so the vendor's scripts load the same file) |
| Trial, notice, grace and read-only dates | `licence-standing.ts` beside it |
| Public keys this build trusts | `public-keys.ts` beside it (written by `licence:keygen`) |
| Looking it up, limits, installing | `apps/server/src/modules/licensing/licence.service.ts` |
| Read-only | `ReadOnlyGuard`, a global guard after the roles guard; routes that must keep working carry `@AllowWhenReadOnly()` |
| The install row | `Installation` table: one row (`id = 1`, a CHECK), the trial's start and the installed licence. Not tenant data, so no row-level security; `sims_app` may not delete it |
| Counting across organisations | `sims_licence_usage(user_id, email)`: a `SECURITY DEFINER` function returning four numbers and nothing about who or where (chapter 4.3) |
| API | `GET /licence/status` (any member), `GET /licence` and `PUT /licence` (system administrators) |
| Web app | Administration → Licence, and the notice at the top of every page |

Tests sign with a key made for each run and give every suite an unlimited licence through
`SIMS_LICENCE`, so frozen test clocks never meet the end of a trial; the licensing suite
removes it to test the trial, the limits and read-only.

## 31.6 Issuing licences (the vendor)

The tools run only on the vendor's machine: the Docker image leaves out the `scripts`
folder.

**Once: make the signing key.**

```bash
npm run licence:keygen
```

This writes the private key to `~/.sims/licence-signing-key.pem` (or `--key <file>`; it
refuses a path inside the repository and never prints the key) and lists its public half
in `public-keys.ts`. Back the key file up somewhere private (a password manager or an
encrypted drive), then commit `public-keys.ts` and redeploy, so builds accept licences
signed with it. `--register` lists an existing key's public half again.

**Each customer: issue a licence.**

```bash
# A paid licence for a group of three companies, for a year
npm run licence:issue -- --licensee "Acme Holdings Ltd" --users 50 --companies 3 --expires 2027-12-31

# A free licence that never ends
npm run licence:issue -- --licensee "My Office" --users unlimited --companies unlimited --no-end --complimentary
```

The file goes to `~/.sims/licences/<licensee>.sims-licence` (or `--out <file>`, never inside
the repository). Send it to the customer; renew by issuing a new one with a later date.
`npm run licence:issue -- --help` lists every option.

**Keys.** Anyone holding the private key can make licences: keep it off shared drives and
out of chat and email. To replace a key, make a new one with `--key`, keep the old public
key listed while its licences are in use, and remove it once they have been replaced.

## 31.7 What it does not do

- It does not phone home or report usage: the check is offline.
- It is not a lock against someone who changes the code: a customer running the image could
  in principle patch it. The licence agreement is what binds them; the check keeps honest
  installs within what they paid for and tells them when to renew.
- Billing for the hosted service (taking payment, plans per organisation) is separate and
  comes later; there, the vendor installs one licence for the whole service through
  `SIMS_LICENCE`.
