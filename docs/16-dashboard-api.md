# 16. Dashboard API

The **Strategy Execution Command Centre** in one call, plus how pillar and objective scores
are calculated. Each panel reuses the service behind its own screen (the register, the
reporting cycle, decisions), so a number on the dashboard always matches the page it
links to.

## 16.1 Endpoint

| Method & path | Who | Purpose |
|---|---|---|
| `GET /api/v1/dashboard` | any member | The whole current plan |
| `GET /api/v1/dashboard?elementId=…` | any member | Narrowed to one pillar or objective (any level) |

An unknown element answers `404 ELEMENT_NOT_FOUND`; a malformed id answers `400`.
Sensitive initiatives the viewer may not see are left out of **every** panel, counts
included (chapter 12.3).

## 16.2 What it returns

| Field | Panel | Notes |
|---|---|---|
| `plan`, `asAt` | Header | Current plan and the moment of calculation |
| `scope` | Breadcrumb | The element narrowed to, or `null` |
| `cycle` | Cycle tracker | Current period (chapter 14) plus `stages`: owner submission, strategy review, sponsor review, report issue — each `DONE`, `CURRENT` or `UPCOMING` with its deadline. `null` between cycles. |
| `tiles` | Headline tiles | `active`, `onTrack`, `atRisk`, `delayed`, `unknown` (effective health), `updatesOutstanding` this cycle |
| `performance` | Pillar performance | Top-level elements — or the scope's children — with stored execution/impact scores and health, and counts of initiatives, at risk and delayed |
| `matrix` | Delivery vs value | Every active initiative in one of five quadrants (below), with exact counts and up to 50 points per quadrant |
| `watchlist` | Initiative watchlist | Top 5 by the register's default order (worst health first, then due date) |
| `decisions` | Decisions required | First 3 open (by due date) and the total |
| `escalations` | Escalations | First 3 open (highest level, then longest at that level), the total, and a count for every level of the organisation's ladder by its own names |
| `milestones` | Milestones · next 14 days | Open milestones due (forecast date, else baseline) in the next 14 days, soonest first, with slip in days; the total and how many are already overdue |

**"Active"** means what the register's Active tab shows: in delivery or on hold. A scoped
dashboard counts initiatives whose home objective is the element or below it, and lists only
decisions and escalations about those initiatives; the unscoped dashboard also lists
organisation-wide items.

### Delivery-vs-value quadrants

| Quadrant | Rule |
|---|---|
| `ON_PLAN_VALUE_OK` | Effective health Green, impact ≥ threshold |
| `ON_PLAN_VALUE_LOW` | Green, impact below threshold |
| `BEHIND_VALUE_OK` | Amber, Red or Unknown, impact ≥ threshold |
| `BEHIND_VALUE_LOW` | Amber, Red or Unknown, impact below threshold |
| `NOT_MEASURABLE` | No impact figure yet |

The threshold is the organisation's `impact.lowValueThresholdPct` (default 50), returned as
`matrix.lowValueThresholdPct`.

## 16.3 Pillar and objective rollups

Every strategy element stores an execution score, an impact score and a health, calculated
from the initiatives and KPIs beneath it (ADR-022):

- **Execution score** = Σ(weight × verified progress) ÷ Σ(weight × planned progress) × 100,
  capped at 100 — "how much of what was planned by today has been delivered". Weights are
  each initiative's contribution weight to the element. 100 when nothing is planned yet;
  empty when no active initiative contributes.
- **Health** = the weighted average percentage points behind plan, banded with the
  organisation's own RAG thresholds (the same bands as initiatives). Unknown when nothing
  contributes.
- **Impact score** = the average % to target of all KPIs at or below the element, each
  clamped to 0–100.

An initiative counts for every element it is linked to **and all of their ancestors**. Only
`ACTIVE` initiatives count towards the scores: paused work has no meaningful plan to be
measured against. Scores are aggregates, so they include sensitive initiatives without
revealing them.

**When they update:** after every health recalculation (milestone verification, updates,
risks, period lock, `POST /initiatives/recalculate`), and whenever an initiative changes
status. The recalculation summary reports `elementsChanged`.

## 16.4 Oversight: missing, overdue, off track

| Method & path | Who | Purpose |
|---|---|---|
| `GET /api/v1/oversight` | Strategy Office, Admin, MD/CEO, Board | Every check over the current plan |
| `GET /api/v1/oversight?pillarId=…` | same | Only what is under one pillar (`404 ELEMENT_NOT_FOUND` otherwise) |

Heads of unit plan the work; the Strategy Office, MD/CEO and Board watch and follow up
(ADR-042). The answer runs seventeen fixed checks, in three groups:

| Group | Checks |
|---|---|
| `MISSING` | Pillars with no objectives · objectives with no owner · objectives with no initiatives (linked to them or below) · initiatives with no owner · with no end date · with nothing planned (no milestones or tasks) · tasks with no owner · with no due date · work waiting for someone invited to join (expired invitations first) · initiatives to be reviewed |
| `OVERDUE` | Open tasks past their due date · open milestones past their forecast (else baseline) date · initiatives not closed past their forecast (else baseline) end, except on hold |
| `OFF_TRACK` | **Initiatives slipping**: still green or amber but with an early warning (chapter 7.4), those heading for red first, by when · initiatives in delivery that are delayed (red) · at risk (amber), by effective health · pillars and objectives red or amber |

Initiative checks cover open initiatives only (not closed or cancelled). Each check returns
its `total` and up to 50 `items`, worst first (longest overdue, expired invitations,
red before amber). An item says what it is (`PILLAR`, `OBJECTIVE`, `INITIATIVE`,
`MILESTONE`, `TASK`), where it opens (`elementId` on the strategy map, else
`initiativeId`), its code, title, its initiative for milestones and tasks, its pillar, a
short `detail` ("12 days overdue", "Task · invitation expired", "Delayed") and the due date
when overdue. For a slipping initiative the detail is its most serious sign, with
"· N more signs", and the due date is when it would turn red. An amber initiative that is
slipping is listed under both checks; each check counts it.

**Who should act** (`responsible`): a task's owner; otherwise, and for milestones, the
initiative's owner (or owner-to-be), else its sponsor, else the owner of the objective it
delivers; an objective's owner; `null` for what is the Strategy Office's (pillars,
objectives with no owner). `counts` totals each group, and `people` lists the ten people
with the most to act on, most overdue first, with their counts per group.

Sensitive initiatives the viewer may not see are never listed, but still count when
deciding whether an objective has initiatives. The checks are a pure function
(`domain/oversight/oversight.ts`) over one snapshot of the plan.

## 16.5 Oversight of projects and meetings

| Method & path | Who | Purpose |
|---|---|---|
| `GET /api/v1/oversight/delivery` | Strategy Office, Admin, MD/CEO, Board | Projects and meeting action items needing follow-up, by department |

Projects (chapter 26) and meetings (chapter 27) sit outside the strategic plan, so they
have their own answer beside the plan's checks (ADR-050). It works before there is a plan.

| Part | What |
|---|---|
| `counts` | Running projects (planning, active, on hold), of those red or amber, overdue project tasks and key milestones, overdue action items |
| `projects` | Each running project: health (the rule of 26.4), share done, owner, end date and whether it has passed with work left, open, overdue and blocked tasks, overdue key milestones, parts with no lead. Red first, then amber, then the most overdue |
| `departments` | Each department with its project parts (and how many have no lead), open and overdue tasks and milestones in them, and the open and overdue action items held by its people (by the holder's department). Work with no known department is under "No department". Most overdue first |
| `overdue` | Overdue project tasks, key milestones and action items, longest overdue first (at most 50; `total` counts all): what, the project or meeting, who holds it with their designation, department, "N days overdue", how often its date has moved (`dueDateMoves`) and its follow-up step (`escalated`: `NONE`, `LEAD`, `OFFICE`; 25.3) |
| `people` | The ten people with the most overdue, with how much they hold open in all |
| `meetings` | For the Strategy Office and administrators only, who keep the meeting register: meetings scheduled in the next 14 days, meetings of the last 90 days with no minutes typed or uploaded, overdue action items of confidential meetings. Null for others |

What each viewer gets:

- **Projects** are those they may see (26.3): every project for the Strategy Office,
  administrators and the MD/CEO; for the Board, only projects they are on.
- **Action items** are every meeting's (not cancelled) for the Strategy Office and
  administrators, and only those of meetings they are part of for the MD/CEO and Board.
- **Confidential meetings** are counted in the departments and in `meetings`, never
  listed: their action items' titles and holders stay with their own people.
