# 25. Reminder emails and scheduled jobs

SIMS emails people about their own work on a timer, so the Strategy Office does not chase
by hand (ADR-043). The same timer moves escalations up the ladder every day (ADR-027).

## 25.1 Endpoints

| Method & path | Who | Purpose |
|---|---|---|
| `GET /api/v1/reminders/settings` | Strategy Office, Admin | On or off, the weekly email's day and hour, due-soon days, when they last went out |
| `PATCH /api/v1/reminders/settings` | Strategy Office, Admin | Change any of `enabled`, `day` (1 = Monday … 7), `hour` (0–23), `dueSoonDays` (0–14, 0 = off) |
| `POST /api/v1/reminders/run` | Strategy Office, Admin | `{ "run": "DAILY" \| "WEEKLY" }`: send this period's now; answers `{ sent, skipped }` |
| `PUT /api/v1/me/email-preferences` | any member | `{ "emailReminders": false }` turns their own reminder emails off |

`GET /me/work` carries `emailReminders`. Settings changes are audited
(`REMINDERS_CHANGED`). Defaults: on, Monday, 08:00, three days ahead, in the
organisation's time zone.

## 25.2 The timer

A system job, `reminders.tick`, runs every 15 minutes on the BullMQ queue (Redis), and once
whenever the app starts. It reads, through the narrow `sims_reminder_organisations()`
function, each active organisation with reminders on: its time zone, day, hour and the
local dates the runs last went out. A pure rule (`domain/reminders/schedule.ts`) says
what is due:

- **Daily**, once per local day, from the set hour.
- **Weekly**, once per week, from the set day and hour. A week missed while the app was
  asleep goes out when it wakes, any later day of that week; it is never sent the week
  after.

Each run is **claimed** by a conditional update of the organisation's
`remindersDailyOn` / `remindersWeeklyOn` (only if it is still earlier), so two servers or
two ticks never both send it. The claimed run is then queued as `reminders.daily` or
`reminders.weekly` for that organisation and runs inside its tenant context, so row-level
security applies as in a request.

## 25.3 What goes out

**Daily**

0. **Market indicators:** new values fetched from each watched indicator's official feed
   (chapter 29.10). A broken assumption is raised now, so its escalation is swept with
   the rest. A feed that fails is logged and shown on the indicator; nothing is emailed.
1. **Early warning:** the owner and sponsor of each active initiative in the current plan
   are alerted (chapter 28) when a new sign of slipping appears ("Early warning: Falling
   further behind plan … · 1 more sign"), once per sign. The signs told are kept on the
   initiative (`earlyWarningsAlerted`); a sign that clears and comes back is told again.
   Alerts by email follow each person's choice.
2. **Escalation sweep:** automatic moves up the ladder that are due (chapter 15). Then
   **overdue board questions:** questions and interventions still waiting past their
   answer time go, once, to the MD/CEO, the Strategy Office and the people on the subject
   as alerts (chapter 33, slice 56e).
3. **Due soon** (when `dueSoonDays` > 0): one email per person listing their open tasks,
   the open milestones of initiatives they own, their open **project tasks** (of projects
   planning, active or on hold) and their open **meeting action items** (of meetings not
   cancelled), falling due after today and within the window. Each item and due date is
   reminded once.
4. **Meetings tomorrow:** the chair and attendees of each scheduled meeting get it in the
   same email, under "Meetings tomorrow", with its time and place; whatever the due-soon
   window. When only a meeting is coming the subject names it ("Meeting tomorrow in …:
   Year-end party committee").
5. **Waiting for someone to join:** people invited three or more days ago, who have not
   joined and still have work waiting (initiatives, tasks, project tasks or meeting action
   items), get one reminder (subject "Reminder: …") listing it,
   with a new 7-day link. Sent in the name of whoever invited them; `remindedAt` stops a
   second one.
6. **Alerts once a day:** people who chose daily alert emails get the day's changes to
   their work in one email (chapter 28.3).

**Weekly** — one email per person who has something to act on, built from the Oversight
checks (chapter 16.4) for which they are the one to act:

| Section | What |
|---|---|
| Overdue | Their overdue tasks, milestones and initiatives, then their overdue project tasks and meeting action items |
| Due in the next 7 days | Their open tasks and their initiatives' milestones, then their project tasks and meeting action items |
| Off track | Their initiatives slipping, delayed or at risk, objectives off track |
| To fill in | Gaps: no owner, no end date, nothing planned, tasks with no owner or date |

The Strategy Office and the MD/CEO always get it, with **Across the plan** on top: the
three totals and the five people to follow up with, linking to Oversight. Each section
shows eight lines and counts the rest; every line links to the initiative, project,
meeting or the strategy map. Sensitive initiatives are left out for people who may not see
them. The weekly email goes out even before there is a strategic plan, for project and
meeting work; the plan at a glance then waits for the plan.

**Overdue follow-up** (daily, slice 48c, ADR-051) — overdue project tasks (of running
projects) and meeting action items (of meetings not cancelled) climb two steps:

| Step | When | Who is told |
|---|---|---|
| 1 · those running it | Late by `overdueLeadDays` (default 3) | The department part's lead and the project's owner; the meeting's chair and whoever scheduled it. Never the holder themselves |
| 2 · the Strategy Office | Late by `overdueOfficeDays` (default 10) | Every Strategy Office member. Not for confidential meetings, which stop at step 1 |

One email per person ("To follow up in …: N items overdue"), in sections **In work you
run** and **Overdue N days or more**, each line saying who holds it and how late it is.
Each item takes each step once (`escalationLevel`, `escalatedAt` on the item); moving its
due date puts it back to step 0. 0 turns a step off. Follow-up emails go out whatever
people's own reminder choice, as escalations do. Oversight (16.5) shows each overdue item's
step.

## 25.4 Once only, and who gets them

- Every email is recorded as a `Notification` with a `dedupeKey` (`weekly:2026-12-21`,
  `due:task:<id>:2026-12-23`, `due:project-task:<id>:…`, `due:meeting-action:<id>:…`,
  `meeting:<id>:2026-12-23`, `follow-up:<kind>:<id>:<due date>:<step>`), unique per person, before it is sent. Sending by hand (25.1)
  and the timer therefore never send the same reminder twice.
- Only active members who have not turned reminders off get them. Invitation emails,
  password resets and work requests are not reminders and always go out.
- A failed email is logged and not retried: the next reminder covers it.
- **Off** (`enabled: false`) stops every reminder email and the timer's escalation sweep;
  escalations still move whenever someone opens the escalation centre or the dashboard.

## 25.5 Running it

The worker runs in the API process unless `JOBS_WORKER=false`; Redis is required
(`REDIS_URL`). Tests use the inline driver, which has no timer: they call the service
directly. On hosts that put the app to sleep when idle (Render's free plan), the timer
stops while asleep and catches up when the app wakes (24.5).
