# 14. Reporting cycle

The monthly loop that turns claims into verified figures: owners report, the Strategy Office
verifies or challenges, sponsors confirm, and the period locks into a snapshot that reports
and Board packs are built from. Powers **My updates**, the dashboard's cycle tracker and the
Strategy Office's review queue.

## 14.1 The loop

```
Strategy Office opens the period (deadlines and reporting line from the ruleset)
  ▼
Owner: draft → submit ──▶ [Line manager: check] ──▶ Strategy Office: verify ──▶ [Sponsor: confirm]
            ▲                    │                           │                        │
            └──── challenge (with a reason) ◀────────────────┴────────────────────────┘
  ▼
Strategy Office: advance stages → lock → snapshots; unreported initiatives turn Unknown
```

Update statuses: `DRAFT → SUBMITTED → REVIEWED → APPROVED`, with `CHALLENGED` sending it back
to the owner. Owners edit only drafts and challenged updates; approved updates are final.

The steps in brackets are the **reporting line** (chapter 7.9, slice 56e2), copied onto the
period when it opens (`reviewLine` on the period). With the line manager step, a submitted
update waits for the owner's line manager (`awaitingLineManager`) before the Strategy Office
may verify it. Without the sponsor step, verifying approves it.

## 14.2 Endpoints

| Method & path | Who | Purpose |
|---|---|---|
| `GET /api/v1/periods` | any member | Periods of the current plan, newest first, with counts |
| `GET /api/v1/periods/current` | any member | The cycle in progress (tracker), or `null` |
| `GET /api/v1/periods/:id` | any member | One period |
| `GET /api/v1/periods/next` | Strategy Office, Admin | The dates suggested for the next cycle, from the cadence |
| `POST /api/v1/periods` | Strategy Office, Admin | Open the next period |
| `POST /api/v1/periods/:id/advance` | Strategy Office, Admin | Next stage (submission → Office review → sponsor review) |
| `POST /api/v1/periods/:id/lock` | Strategy Office, Admin | Lock and snapshot |
| `GET /api/v1/my-updates` | any member | What I owe this cycle, most urgent first |
| `GET /api/v1/periods/:id/updates` | Office sees all; sponsors and owners their own | Review queue (`?status=`) |
| `GET /api/v1/periods/:p/updates/:initiativeId` | owner, sponsor, Office, oversight roles | The update form |
| `PUT /api/v1/periods/:p/updates/:initiativeId` | owner, Office | Save draft |
| `POST …/submit` | owner, Office | Submit (optionally with final changes) |
| `POST …/endorse` | the owner's line manager; Office on their behalf | Check it before verification, when the period has that step |
| `POST …/verify` | Office | Verify figures per milestone (refused while it waits for the line manager: `409 AWAITING_LINE_MANAGER`) |
| `POST …/challenge` | Office; the line manager while it waits for them; sponsor once verified | Send back with a reason |
| `POST …/approve` | sponsor (Office on their behalf) | Confirm |
| `POST …/comments` | owner, sponsor, Office | Comment; an owner writing on a challenged update is recorded as a response |

## 14.3 Periods and deadlines

- **Running the cycle** is done by the Strategy Office from **Update reviews**: the title
  row's button moves the cycle to its next stage or locks it (naming the updates that stop
  a lock, and optionally approving those still with the sponsor); between cycles, **Open the
  next cycle** opens one on the suggested dates (slice 56f).
- `GET /api/v1/periods/next` (Strategy Office, Admin) suggests the next cycle from the rules'
  cadence (chapter 7.10): `cadence`, `name` ("November 2026", "Q1 2027" or "16–29 Nov
  2026"), `startDate`, `endDate` and `opensOn` — the period after the latest one, opening
  as many days into it as that one did.
- Opening takes a name, the period's dates and `opensOn`. Stage deadlines come from the
  ruleset's reporting cycle in **working days** (Mon–Fri) from `opensOn`, closing at
  **17:00 in the organisation's time zone** (daylight saving handled). They are stored on the
  period, so a later rule change never moves a cycle in progress.
- **Several cycles may run at once** (slice 56g, ADR-074): the Strategy Office may open the
  next one before locking the last. Names are unique. Update reviews and My updates show a
  **Cycle** switcher when more than one is open; `GET /api/v1/my-updates?periodId=` picks
  one, and the response lists `openPeriods` (oldest first). Without `periodId`, My updates
  shows the oldest cycle with something to do, else the newest.
- A period records its `cadence` at opening; My updates titles itself by it ("Fortnightly
  progress update").
- The tracker returns `cycleDay` ("Day 6 of 8") and counts: `owed`, `in` (submitted in any
  form), `outstanding`, `drafts`, `awaitingLineManager`, `awaitingVerification`,
  `challenged`, `awaitingSponsor`, `approved`.
- **My updates** also returns `toCheck`: updates from people who report to the caller,
  waiting for their check. The review queue lists those updates for their line manager.
- **Who owes an update:** active initiatives that were active before the deadline and had
  started by the period's end (chapter 7.4).

## 14.4 The update form

One response carries everything the screen needs:

- **Lines**, one per milestone: weight, last verified %, this month's claim, verified % (once
  verified), forecast date, a note. Milestones verified complete are **locked at 100%**.
- **Evaluation**, recalculated on every save: claimed completion, planned completion today,
  variance (pp) and a **health preview** — what the rules engine would say with the claimed
  figures (including caps and forced Red).
- **Checklist** ("Before you submit"):

| Item | Blocking? |
|---|---|
| Every milestone has a completion value | Yes |
| Progress described this period | Yes |
| Variance explanation — when more than the Green limit behind plan | Yes |
| Recovery action — same condition | Yes |
| Evidence uploaded this period where a claim rose above the last verified figure (on milestones that need evidence) | Yes (chapter 21) |

- **Open risks and issues**, the **comment thread**, and `can` — which actions the caller may
  take right now (edit, submit, verify, challenge, approve, comment), so the screen shows
  exactly the right buttons.

## 14.5 Submitting, verifying, confirming

- **Submit** is refused until blocking checklist items are done (`409 UPDATE_INCOMPLETE`,
  listing them). It records claimed and planned progress and the previewed health, copies
  claims and forecasts to the milestones, stamps `lastUpdateAt`, and recalculates health —
  clearing the "Update overdue" flag.
- **Verify** (Strategy Office) needs a figure for every line, **never above the claim**. The
  verified figures become the milestones' verified completion — what progress and health are
  measured on — and a milestone at 100% is marked complete with today's date.
- **Challenge** requires a reason (10+ characters), stored as a `CHALLENGE` comment.
- **Endorse** is the line manager's check (an optional note). The line manager is the owner's
  active manager on the people list, fixed at submission; an owner without one skips the
  step. Resubmitting starts the line again. The line manager is alerted when an update
  waits for them, and may see it even when the initiative is sensitive.
- With no sponsor step, **verify** also approves: it stamps `approvedAt` and
  `lastVerifiedUpdateAt`.
- **Approve** is the sponsor's confirmation; the Strategy Office may confirm on their behalf
  (recorded as such). Approval stamps `lastVerifiedUpdateAt`.
- Audit events: `UPDATE_SUBMITTED`, `UPDATE_RESUBMITTED`, `UPDATE_ENDORSED`
  (`onBehalfOfLineManager`), `UPDATE_VERIFIED`, `UPDATE_CHALLENGED`, `UPDATE_APPROVED`.

## 14.6 Locking

A period may be locked **at any stage** (slice 56g, ADR-074). Locking is refused while an
update is still submitted or challenged — unless `lockUnfinished: true` — or awaiting the
sponsor — unless `approveAwaitingSponsor: true` (`409 UPDATES_PENDING`, naming each
initiative). Locking then, in one transaction:

1. approves sponsor-pending updates if asked (recorded as approved at lock); updates left
   unfinished stay as they are, the audit's `after.unfinished` lists them, and the report
   snapshot marks each such initiative `updateUnfinished` — shown in the packs as
   "update not finished";
2. marks the period `LOCKED`;
3. recalculates health — initiatives that owed an update and never reported become
   **Unknown**, unless a hard fact forces Red;
4. writes a progress snapshot for every active initiative (the planned-vs-actual history);
5. writes a `PERIOD_LOCK` report snapshot: each initiative's figures, the strategy tree
   with its scores, KPIs, open decisions and escalations, and the year's benefits. These are
   the frozen numbers board packs are built from (chapter 22).

After locking, nothing in the period can change (`PERIOD_LOCKED`).
