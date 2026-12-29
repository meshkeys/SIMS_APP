# 7. Governance rules (rulesets)

Each organisation runs on a **ruleset**: versioned JSON validated by
`rulesetConfigSchema` in `@sims/contracts` (shared, so the Administration screen and the
server validate rules identically). Changes follow maker-checker (proposed,
approved by the MD/CEO, logged). Only one ruleset is `ACTIVE` per organisation at a time —
enforced by the database.

## 7.1 Contents

| Section | Setting | Default |
|---|---|---|
| `rag` | `greenMaxPpBehind` — up to this many pp behind plan is Green | 5 |
| | `amberMaxPpBehind` — up to this is Amber; beyond is Red | 15 |
| `healthModifiers` | `overdueCriticalMilestoneForcesRed` | on |
| | `openCriticalIssueCapsAtAmber` | on |
| | `blockedDependencyCapsAtAmber` (`minDaysBlocked`, `criticalPathOnly`) | on, 14 days, critical path only |
| | `missedUpdateMakesUnknown` — no stale Green in the Board pack | on |
| `overrides` | `expiryDays` | 30 |
| | `minimumRole` allowed to override | Executive Sponsor |
| `escalation` | `levels` — see 7.2 | 4 levels |
| | `criticalStartsAtLevel` — critical items skip lower levels | 3 |
| `reportingCycle` | `cadence` — how often owners report: `FORTNIGHTLY` (every two weeks), `MONTHLY` or `QUARTERLY`. It sets the dates suggested for the next cycle; any length may be chosen when opening — see 7.10 | Monthly |
| | Stage windows (working days): owner submission / Strategy Office review / sponsor review / report issue | 1–3 / 4–5 / 6–7 / 8 |
| | `reminderDaysBeforeDue` | 2 and 0 |
| `impact` | `lowValueThresholdPct` — below this % of expected impact, delivered work is "not creating value" | 50 |
| | `onTrajectoryMinPct` / `slightlyBehindMinPct` — KPI trajectory bands, in % of the way from baseline to the target due (chapter 20.3) | 50 / 40 |
| `decisionRights` | `budget` — the sponsor approves a rise up to `sponsorMaxPct` of the baseline and `sponsorMaxAmount`; the MD/CEO up to `ceoMaxPct` and `ceoMaxAmount`; above goes to the Board. An empty amount (or MD/CEO %) means no limit — see 7.7 | 10% / no amount; 25% / no amount |
| | `dates` — days later the end date may move: `sponsorMaxDays`, `ceoMaxDays` (empty: no limit, nothing goes to the Board) | 30 / 90 days |
| | `scope` — who approves a change of scope: sponsor, MD/CEO or Board | Sponsor |
| `oversight` | `boardReview` — how often the Board reviews: `MONTHLY`, `QUARTERLY`, `HALF_YEARLY`. Matters arising in a Board pack cover the whole board period — see 7.8 | Quarterly |
| | `groupExecutivesMayIntervene` — a group executive looking in from the parent may raise interventions (the Board always may) | Yes |
| | `answerQuestionsWithinDays` / `answerInterventionsWithinDays` — calendar days management has to answer before a question is overdue and goes to the MD/CEO | 14 / 7 |
| `reviewLine` | `lineManagerFirst` — the owner's line manager checks a monthly update before the Strategy Office verifies it — see 7.9 | No |
| | `sponsorConfirms` — the sponsor confirms a verified update; off, verification approves it | Yes |
| `projectRights` | `approverMaxPct`, `approverMaxAmount` — a project's approver decides a resource request up to this share of the project's budget and this amount; above goes to the MD/CEO. Empty means no limit — see 7.11 | 10% / no amount |

## 7.2 Escalation ladder

The ladder is fully configurable: **1 to 10 levels**, each with a name, a description, who
decides, and when unresolved items arrive automatically.

Escalations are raised by people, or by SIMS itself when an initiative's assumption
against a market indicator breaks (source *Broken assumption*, chapter 29.8). Either way
the severity sets where it starts.

| Field | Meaning |
|---|---|
| `level` | Position, numbered 1, 2, 3… without gaps |
| `name` | Shown on the ladder, e.g. "Executive sponsor" |
| `decidedBy` | `INITIATIVE_OWNER`, `INITIATIVE_SPONSOR`, or `ROLE` (e.g. CEO, BOARD) |
| `autoEscalateAfterDays` | Day on the ladder at which an item moves here; level 1 = 0; `null` = only by explicit decision |

Validation rules: levels contiguous from 1; timings strictly increase; once a level is
manual-only, every level above it is too; `criticalStartsAtLevel` must exist on the ladder.

Default ladder:

| Level | Name | Decided by | Arrives |
|---|---|---|---|
| L1 | Initiative owner | Initiative owner | when raised |
| L2 | Executive sponsor | Initiative sponsor | after 7 days |
| L3 | MD/CEO · EXCO | CEO | after 14 days, or immediately if critical |
| L4 | Board | Board | by EXCO decision only |

**Timing.** Each level gets its own window (the gap between its `autoEscalateAfterDays`
and the next level's), counted from when the item reached it. Left alone, an item raised at
L1 moves to L2 on day 7 and to L3 on day 14. An item moved up early by decision gets the
next level's full window from then; one moved back down gets a fresh window, so it does not
bounce straight back up.

Every level change is recorded with the level's **name at that moment** and the ruleset
version, so history stays accurate after the ladder is renamed or resized.

## 7.3 How completion is calculated

Code: `apps/server/src/domain/delivery/progress.ts`.

- **Verified completion** = Σ(milestone weight × verified completion) ÷ Σ weight.
- **Planned completion** on a date = Σ(weight × share of each milestone's planned window
  that has elapsed) ÷ Σ weight. A milestone's window runs from its `baselineStartDate`
  (or the initiative's start) to its `baselineDate`, and is planned to progress evenly.
- Milestones with weight 0 (e.g. "Vendor contract signed") do not count toward completion
  but still matter to the health rules.
- All dates are calendar days (UTC), so a figure is stable for the whole day.

## 7.4 How health is calculated

Code: `apps/server/src/domain/delivery/health.ts` — a pure function of facts and the
organisation's ruleset. It runs identically in requests, background recalculation, the
demo seed and the admin "impact preview".

| Step | Rule | Effect |
|---|---|---|
| 1 | **Progress vs plan** — pp behind = planned − verified | ≤ Green limit → Green; ≤ Amber limit → Amber; beyond → Red. Ahead of plan is Green |
| 2 | **Open critical issue** (if enabled) | Caps at Amber: the best possible status is Amber. Never improves a worse status |
| 2 | **Blocked dependency** for ≥ N days (if enabled; optionally critical-path only) | Caps at Amber |
| 3 | **Overdue critical milestone** (if enabled) — not complete and past its *baseline* date | Forces Red, whatever else is true |
| 4 | **Missed update** (if enabled) — no update in the most recent **locked** period | Unknown, unless Red was forced in step 3 |
| — | **Update overdue** — the open period's submission deadline has passed with no update | Flag only: status unchanged, shown as "Update overdue · N days" |

An update is **owed** for a period only if the initiative was active before that period's
deadline (`activatedAt`) and had started by the period's end (`baselineStart`). A new
initiative is never flagged for a cycle it was not part of.

Every rule that fires adds a reason with a plain-language `detail`, stored on the initiative
(`healthReasons`) for the "Why this status?" panel. Example (DIG-004):

| Rule | Result | Detail |
|---|---|---|
| Progress vs plan | Amber | 9 pp behind plan (Green up to 5 pp, Amber up to 15 pp) |
| Open critical issue | Amber | Open critical issue: "Core banking API not ready for integration testing" |
| Blocked dependency | Amber | Blocked for 14 days by DIG-011 Core Banking API Layer |
| Overdue critical milestone | **Red** | Critical milestone "Vendor contract signed" overdue by 9 days |

**Missing updates: a two-stage rule.** The aim is a true picture without punishing owners
who still have time:

| When | What people see |
|---|---|
| Before the submission deadline | The normal status |
| Deadline passed, no update yet (cycle still open) | The status, plus **"Update overdue · N days"** — the figures are visibly not fresh, and the update is chased (escalation, reminders) |
| Period locked, still no update | **Unknown** — unverifiable figures never reach the Board pack |

A silent initiative cannot look better than it is: planned progress keeps rising every
day while verified progress stands still, so its status drifts towards Amber and Red on
its own. In the demo, CX-004, DIG-007 and REV-005 carry the overdue flag (the register's
"2 Oct · overdue", the dashboard's "Updates outstanding: 3").

**Overrides.** A manual override (reason, author and expiry are mandatory) is shown
instead of the calculated status until it expires; the calculated status and its reasons
remain visible alongside it.

### Early warning: slipping before it turns red (slice 51e)

Health says where an initiative stands today. **Early warning** looks at which way it is
going, so the owner can act while it is still Green or Amber. Code:
`apps/server/src/domain/delivery/early-warning.ts`, a pure function like health, from the
last 90 days of progress snapshots, the milestones and the tasks. It looks only at
**active** initiatives that are **Green or Amber** (Red and Unknown already ask for
action), and needs at least 28 days of history for the trends.

| Sign | When | Example |
|---|---|---|
| **Heading for Red** | The gap behind plan has widened over the period and, at that pace, passes the ruleset's Amber limit within 60 days | "Falling further behind plan by about 10.1 pp a month: at this pace it turns Red around 21 Nov 2026" |
| **Milestone slipping** | An open milestone is past its forecast (else baseline) date, forecast later than its baseline date, or due within 21 days and under half done; critical ones first | "Critical milestone “Vendor contract signed” is forecast 2 weeks late (due 7 Dec 2026)", "Milestone “Build” is 5 weeks overdue and not done (forecast 17 Nov 2026, due 3 Nov 2026)" |
| **Stalled** | Verified progress has not risen for 28 days or more, while the plan has | "No verified progress since 2 Sep 2026, though 6 pp more was planned" |
| **Finishing late** | Behind plan and, at the pace of the period, it ends 30 days or more after its baseline end (not shown when stalled) | "At the current pace it finishes around March 2027, 3 months after its end date of 31 Dec 2026" |
| **Dates keep moving** | Open tasks whose due date has been moved twice or more | "2 open tasks have had their due date moved 2 or more times" |

The signs are listed most serious first, in that order. The thresholds are fixed in code,
not in the ruleset; only the Amber limit comes from the organisation's rules, so
"turns Red" means Red by its own rules. Nothing is stored: the signs are worked out each
time, except for which ones the owner and sponsor have already been told about (see 25.3).

## 7.5 Versioning the rules format

`schemaVersion` identifies the shape of the JSON. When the shape changes, a new version is
added with a migration function; stored rulesets are never reinterpreted.

## 7.6 Changing the rules

1. **Preview.** The Strategy Office edits a copy of the live rules and sees what it would
   change on today's portfolio (chapter 15.7): initiatives whose status would move (a valid
   manual override still wins), KPIs whose trajectory would move, and the change in
   delivered-but-low-value work. Nothing is saved.
2. **Propose.** Saving with a reason creates the next version as *pending approval* and a
   decision for the MD/CEO ("Approve rule change v5: …") listing every change in plain words.
   Only one proposal can wait at a time.
3. **Decide.** The MD/CEO approves or rejects it in Decisions required. Nobody approves their
   own proposal, and the Strategy Office cannot approve on the MD/CEO's behalf.
4. **Apply.** An approved version becomes active immediately, and the previous one is kept
   as superseded. Every active initiative's health (and the pillar rollups) and every KPI's
   trajectory are recalculated under it, in the same transaction. A rejected or withdrawn
   proposal changes nothing.

Escalation ladder and reporting-cycle changes apply to what happens next: escalations move on
the new timings from their current level, and a period already open keeps its deadlines.

## 7.7 Decision rights: who approves a change (slice 51g)

A change to an initiative in delivery goes through a change request (chapter 15.4). Who
approves it depends on its size, under the `decisionRights` rules (ADR-063). The ladder is
always the sponsor, then the MD/CEO, then the Board; the request goes to the **lowest level
whose limits it stays within**:

- **Budget:** the rise is measured as a share of the baseline budget *and* as an amount, and
  must be within both of a level's limits. With the defaults, a 10% rise stays with the
  sponsor, 18% goes to the MD/CEO, 30% to the Board. A cut stays with the sponsor. A first
  budget (none before) can only be judged by an amount limit; with none set it goes up.
- **Dates:** measured by how many days later the end date moves. Moving milestones while
  keeping the end date, or bringing it forward, stays with the sponsor.
- **Scope:** always the level chosen.

Then three safeguards, in this order:

1. The Board cannot see **sensitive** initiatives, so their Board-level changes go to the
   MD/CEO.
2. **Nobody approves their own request:** when the sponsor asks (or there is no sponsor),
   the MD/CEO decides; when the only MD/CEO asks, the Board does.
3. **The Board decides together:** no one person is named, and any Board member may record
   the decision (never the requester).

The request keeps the level and the reason ("The budget rises by ₦45m (18%), above the
sponsor's limit of 10%"), shown in the request dialog before sending, on the initiative's
change history, and in the audit trail. Rights are part of the versioned rules, so a change
to them is proposed, previewed and approved like any other rule; requests already waiting
keep the approver they were sent to.

## 7.8 Board oversight (slice 56e)

How the Board oversees the strategy (chapter 33, ADR-071). Stored rulesets from before the
section get the defaults; changing it is proposed and approved like any rule.

- **Board rhythm.** Management reviews every reporting cycle (`reportingCycle.cadence`);
  the Board reviews less often. Locking a period freezes as *matters arising* the questions
  still open and those closed since the **board period** began: the calendar quarter (or
  half-year, or month) the period ends in, as Board pack titles count quarters. So a
  September pack lists what was closed in July and August too.
- **Who may intervene.** The Board always; a group executive in a group view unless
  `groupExecutivesMayIntervene` is off. The subsidiary's own rules decide.
- **Answer times.** A question or intervention is due an answer this many days after it was
  asked. Still waiting after that, it is **overdue**: the daily run (chapter 25) tells the
  MD/CEO, the Strategy Office and the people on the subject, once (`Comment.escalatedAt`).
  A changed answer time applies to every waiting question from the next run.

## 7.9 The reporting line (slice 56e2)

Who checks a monthly update, and in what order (chapter 14, ADR-072). Set in
Administration → Reporting cycles, under **Who checks an update**.

```
Owner submits ─▶ [line manager checks] ─▶ Strategy Office verifies ─▶ [sponsor confirms] ─▶ locked
```

- **The Strategy Office always verifies.** It is the independent check: the figures it
  verifies are what progress and health are measured on, so it cannot be switched off or
  moved.
- **Line manager first** (`lineManagerFirst`, off by default). The owner's line manager —
  their manager on the people list (`Membership.managerId`) — checks the update first:
  they mark it checked or send it back with a reason. An owner with no active line manager
  goes straight to the Strategy Office. The Strategy Office may check it for them, which
  is recorded, as it may confirm for a sponsor.
- **Sponsor confirms** (`sponsorConfirms`, on by default). Off, the Strategy Office's
  verification approves the update.
- A cycle **keeps the line it opened with**: both choices are copied onto the period when it
  opens, like its deadlines, so a rule change applies from the next cycle.
- Stored rulesets from before the section get the defaults: Strategy Office, then sponsor —
  the order every cycle had before.

## 7.10 How often owners report (slice 56f)

`reportingCycle.cadence` sets the rhythm of the reporting cycle (chapter 14, ADR-073):
**every two weeks**, **every month** (the default) or **every quarter**. Management usually
reviews every two weeks or monthly; the Board reviews less often (7.8).

- When the Strategy Office opens the next cycle, its dates are **suggested** from the
  cadence: the period straight after the last one (the next calendar month or quarter, or the
  next fourteen days), opening as many days into it as the last cycle did. Every field can be
  changed.
- **No length is imposed** (slice 56g, ADR-074): the Strategy Office decides how long each
  cycle runs. Every two weeks, a cycle may run past the start of the next one; cycles may
  overlap.
- **Stages may share days.** The rules only keep them in order: a stage cannot start
  before the one before it (`A stage cannot start before the one before it`), and the
  report is issued on or after the last day of sponsor review.
- A period records the cadence it opened with, so a change applies from the next cycle.

## 7.11 Project resource requests (slice 51i)

Who decides a project's resource request (chapter 26.5.1, ADR-079). Set in
Administration → Decision rights, under **Project resource requests**.

- Each project names an **approver** in its settings. The approver decides a request whose
  cost is within **both** limits: `approverMaxPct` of the project's total budget and
  `approverMaxAmount`. Anything above goes to the **MD/CEO**. An empty limit is no limit;
  both empty, the approver decides every request.
- A request with no cost stays with the approver. On a project with no budget yet a share
  cannot be measured, so only an amount limit keeps a request with the approver.
- Nobody decides their own request; the fallbacks are in chapter 26.5.1.
- Stored rulesets from before the section get the default: 10% of the budget, no amount.
