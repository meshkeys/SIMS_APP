# 32. Groups of companies

A holding company can run SIMS for itself and its subsidiaries on one install (slice 56a,
ADR-069). The parent creates each subsidiary. People it chooses get a **group role** and,
through it, a view-only place in every subsidiary, opened with the company switcher.
Subsidiaries run their own strategy and work, and never see each other.

It comes in four slices:

| Slice | What it adds |
|---|---|
| 56a (this) | The structure: a parent creates subsidiaries, gives group roles, and those people look into every subsidiary and comment on its monthly updates, changing nothing else |
| 56b | Board oversight: the group, like each company's own Board, questions and comments on the strategy (the plan, its elements and initiatives), and raises interventions (chapter 33). The parent does not approve a subsidiary's work |
| 56c | Group objectives: a subsidiary may link its objectives to the group's (optional), and the group sees how each is doing in its companies |
| 56d | Group oversight: one view comparing every company's health, progress, risks and budget |

## 32.1 The structure

- `Organisation.parentId` points a subsidiary at its parent. The group is **one level
  deep**: a subsidiary cannot add companies (`409 NOT_A_PARENT`), and a company with a parent
  cannot be a parent. The foreign key is `RESTRICT`, so a parent cannot be deleted while it
  has subsidiaries, and a check stops a company being its own parent.
- Any organisation that is not a subsidiary can become a parent by adding one.
- A subsidiary is created by a **system administrator of the parent** (Administration →
  Group of companies → Add a company): its name, sector, country, currency and time zone,
  and its first administrator's name, email and job title. It copies the parent's
  subscription, starts in set-up (`ONBOARDING`) with the default rules, and its first
  administrator is invited by email with the roles a sign-up founder gets (system
  administrator and Strategy Office). They finish set-up as a new company would.
- Linking existing companies into a group is not offered.
- The licence counts a subsidiary as one more company, and its invited administrator as a
  place (chapter 31): adding one is refused at the licence's limits.

## 32.2 Group roles

A system administrator of the parent gives a group role to chosen people **in the parent**:

| Group role | In every subsidiary they see it as | Sensitive initiatives |
|---|---|---|
| Group executive | Its MD/CEO (role `CEO`) | Seen in full |
| Group board | Its Board (role `BOARD`) | Only in totals |

The role is kept on the person's parent membership (`Membership.groupRole`). For each
subsidiary SIMS keeps a membership for them with the new status `GROUP`, the matching role,
and `viaGroup` set. Giving, changing or removing a group role updates those memberships in
every subsidiary, and a subsidiary added later gets them at once. A group membership is
usable only while the subsidiary is `ACTIVE`: during set-up it is not in the switcher.

When someone leaves the parent (their access ends), their group role goes and with it every
group membership. Someone who is already a real member of a subsidiary keeps their own
membership there; the group does not replace it.

Because they have the status `GROUP`, not `ACTIVE`, group viewers are never offered as
owners or approvers, never get reminders or alerts there, do not count against the licence a
second time, and are left out of the subsidiary's Users & roles. Administration → Group of
companies in a subsidiary lists them instead, so it knows who from the group can see it.

## 32.3 Look and comment

When someone opens a subsidiary through a group membership, their access token carries the
claim `gv: true` (chapter 5) and the session says `membership.groupView: true`. A global
guard refuses every change in that session except taking part in the discussion: routes
marked `@AllowInGroupView()`: commenting on a monthly update
(`POST /periods/{periodId}/updates/{initiativeId}/comments`) and board oversight threads
(`POST /threads`, replies and closing; chapter 33). Every other change gets:

```json
{ "status": 403, "code": "GROUP_VIEW_ONLY",
  "detail": "You are seeing this company from its group, so you can look and comment but not change anything here. Switch back to your own company to work." }
```

Reading works as it would for the role. The MD/CEO and the Board, in any company and so
also from a group, read every monthly update of an initiative they can see and may comment
on it (`UPDATE_DISCUSSANT_ROLES`); they cannot verify, challenge or approve unless they are
its sponsor or in the Strategy Office. The Board still sees no sensitive initiative's
update. A licence that has run out stops comments too. The web app shows a notice on every page while in a
group view, with a button back to their own company, and the switcher marks group companies
**Group view**.

## 32.4 API

| Endpoint | Who | What |
|---|---|---|
| `GET /api/v1/group` | System administrators | The group as this company sees it: a parent's subsidiaries, people with a group role and who could be given one; or a subsidiary's parent and its viewers |
| `POST /api/v1/group/subsidiaries` | System administrators of a company with no parent | Create a subsidiary and invite its first administrator. `201` with the subsidiary, whether the email was sent, and the group |
| `PUT /api/v1/group/oversight/{membershipId}` | System administrators of a company with no parent | `{ "groupRole": "GROUP_EXECUTIVE" \| "GROUP_BOARD" \| null }` for an active member of this company |
| `GET /api/v1/group/overview` | People with a group role, the Strategy Office and the MD/CEO | Every company of the group side by side (32.7). `403 NOT_GROUP_OVERSEER` for others and in a group view |

Everything is audited: `SUBSIDIARY_CREATED` and `GROUP_ROLE_CHANGED` in the parent;
`ORGANISATION_CREATED`, `GROUP_VIEW_GIVEN` and `GROUP_VIEW_ENDED` in the subsidiary. The
subsidiary records who set it up as a membership without access (status `DEACTIVATED`,
`viaGroup`), which is the invitation's sender and the first rules' author.

## 32.5 Tenancy

Each subsidiary is its own tenant, with row-level security as before; the group adds no
cross-tenant reads of business data. Listing a group's companies uses one narrow
`SECURITY DEFINER` function, `sims_organisation_group(org)`, which returns the parent and the
subsidiaries of an organisation (id, name, slug, status, relation, created) and nothing else
(chapter 4). Writing into a subsidiary (creating it, giving group views) happens inside that
subsidiary's own tenant context.

## 32.6 Group objectives (slice 56c)

A subsidiary may say which of the group's objectives each of its own contributes to
(ADR-075). It is optional: each company sets its own strategy, and links what it chooses.

- **Linking** is done by the subsidiary's Strategy Office (and system administrators) on its
  strategy map: `PUT /api/v1/elements/{id}/group-objective` with `{ "groupElementId": … }`,
  or `null` to unlink. Any element may be linked, to any element of the parent's **current
  plan** (`GET /api/v1/group/objectives` lists it, top level first); anything else is refused
  (`400` on `groupElementId`). A company with no parent gets `409 NOT_A_SUBSIDIARY`. Never
  from a group view. Audited: `GROUP_OBJECTIVE_LINKED`, `GROUP_OBJECTIVE_UNLINKED`.
- An element's detail carries `groupObjective` (code, title, level, the parent's name) in the
  subsidiary, and `canLinkGroupObjective`.
- **Across the group.** In the parent, an element's detail carries `groupContributions`:
  each active subsidiary's elements linked to it, with the company, code, title, and their
  execution and impact scores and health as that company calculates them. It is shown to
  people with a group role and to the parent's Strategy Office and MD/CEO; `null` for others
  and outside a parent. Nothing else of the subsidiaries is read.
- Linked elements in an archived subsidiary plan drop out. When the parent deletes the
  element, the links are cleared (`ON DELETE SET NULL`). Linking to a parent element of an
  older plan is kept, but no longer offered.
- Two `SECURITY DEFINER` functions carry what crosses between companies:
  `sims_group_elements(org)` and `sims_group_contributions(org)` (chapter 4).

## 32.7 Group of companies page (slice 56d)

In a holding company, **Group of companies** in the menu (Command) shows every company side
by side (ADR-076): the holding company first, then each subsidiary. It is offered to people
with a group role and to the holding company's Strategy Office and MD/CEO
(`membership.groupOverview` in the session, chapter 5).

`GET /api/v1/group/overview` returns, for each company:

| Field | What |
|---|---|
| `relation`, `status`, `currency` | `PARENT` or `SUBSIDIARY`; `ACTIVE` or `ONBOARDING` ("Being set up"); the company's own currency |
| `initiatives` | `active` and `onHold` initiatives of its non-archived plans; `health`: how many active ones are green, amber, red or unknown, the Strategy Office's override counting while it lasts |
| `progress` | Average verified and planned-by-now progress of the active initiatives, `null` when there are none |
| `risks` | Open risks, of which high or critical, and open issues |
| `budget` | Baseline budget and spend of active and on-hold initiatives, in the company's currency, `null` when none |
| `lastLockedPeriod` | The name and lock date of its latest locked cycle, or `null` |

- Only totals cross between companies, through `sims_group_overview(org, now)` (chapter 4);
  sums are never added across companies, which may use different currencies.
- A subsidiary, or a company with no subsidiaries, gets `{ "companies": [] }`.
- **Open** goes into a subsidiary through the company switcher, view only for group roles,
  and is offered only for the companies the person may open.
- Progress shows red when verified progress is five points or more behind plan.

## 32.8 Group Board packs (slice 56d2)

The holding company's Board packs include the group (ADR-077):

- When the holding company locks a cycle, its snapshot freezes what each subsidiary's own
  **latest locked cycle** reported: approved figures, never live ones. A subsidiary that
  has not locked a cycle shows as not yet reported.
- The Quarterly Board pack gains **Group of companies**, on by default; the Monthly
  management report may add it. It lists each company's initiatives by health and its
  verified against planned progress, then the group objectives across the companies
  (chapter 22.3), in PDF, PowerPoint and Excel.
- Only totals and linked objectives cross between companies, through
  `sims_group_snapshots(org, at)` (chapter 4). No subsidiary initiative is named, and
  nothing is added up across companies.

## 32.9 Not yet

- A parent cannot yet resend a subsidiary's first invitation. If the email fails, the
  company and its invitation are kept, but nobody can resend it from the app yet; fix the
  email settings before adding companies.
- The parent does not approve a subsidiary's work: management runs each company and the
  group oversees it (ADR-070). Keeping some decisions for the group ("reserved matters")
  is not planned (ADR-082): the Board comments and questions, management decides.
