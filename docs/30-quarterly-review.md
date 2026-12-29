# 30. Quarterly review

The **quarterly review** (a tab of the Command Centre, after Oversight) is how the
Strategy Office and the MD/CEO realign the portfolio with what has changed (slice 51f,
ADR-061). Each quarter they look at every initiative in delivery together: its health,
its early warnings (chapter 7.4) and any broken assumption (chapter 29.8). Then they give
each one a **priority** and a **decision**: continue, speed up, pause or stop. Closing the
review carries the decisions out, and owners and sponsors are told.

## 30.1 Who does what

| Who | Can |
|---|---|
| Strategy Office, MD/CEO | Start a review, record and change decisions, close it, discard an open one |
| System administrators, Board | Read every review (the Board without sensitive initiatives) |
| Owners and sponsors | Are alerted to decisions about their initiatives and see the latest on the initiative page |

## 30.2 What a review covers

- **The current plan's initiatives in delivery**: active and on hold. Drafts and
  initiatives not started, closed or cancelled are not part of it.
- **One open review at a time** per organisation (a partial unique index). Its suggested
  name is the calendar quarter of the organisation's local date, e.g. "Q1 2027 review".
- **What needs attention comes first**: red; then a broken assumption or heading for red;
  then other early warnings; then amber; then unknown; then the rest. Paused work comes
  after running work at the same level, then by priority and code.
- **Objectives with nothing in delivery**: objectives with no initiative running or on
  hold linked to them or below, so the review can start one or agree they wait.

Each row shows the initiative, its pillar, owner and current priority, verified against
planned progress, each broken assumption ("Assumed naira per US dollar stays at or below
1,600 ₦ per $: now 1,650 ₦ per $") and each early warning.

## 30.3 Decisions

| Decision | When the review closes |
|---|---|
| Continue | Carries on. An initiative on hold resumes |
| Speed up | Carries on, with the owner asked to go faster. An initiative on hold resumes |
| Pause | Goes on hold (an initiative already on hold stays so) |
| Stop | Is cancelled; its history is kept |

- **A priority from 1 (highest) to 5** comes with each decision; it starts at the
  initiative's current priority.
- **A reason** is required unless the decision is to continue: the owner and sponsor are
  told it.
- **Continue the rest** records continue, at the current priority, for every initiative
  not yet decided, in one go: most of a portfolio usually carries on, so only the changes
  need a dialog. Decisions already made are kept.
- **Nothing changes on an initiative until the review closes.** Decisions can be changed
  while it is open; each one is in the audit log.

## 30.4 Closing

Closing needs a decision on every initiative in delivery (`409 DECISIONS_MISSING` names
the first ones missing). An optional **summary** records what the review concluded.
Then, in one transaction:

1. Each initiative gets its new priority, and its status moves as in 30.3. Moves go
   straight through: a review decision is the Strategy Office's or MD/CEO's to make.
2. The decision keeps the signals, status and priority **as they were at closing**, so a
   closed review reads the same later.
3. The audit log records the change on the initiative ("Q4 2026 review: Pause, priority
   2 → 3" in its activity).
4. Everyone on the initiative is alerted to any change: "Q4 2026 review decided to pause it
   (funding moved to DIG-004); priority 2 → 3". A plain "continue" at the same priority
   is not alerted.
5. Resumed initiatives get their health recalculated, and pillar and objective scores are
   rolled up again.

A closed review cannot be changed or discarded. An open one can be discarded with its
decisions; nothing has changed on the initiatives then.

## 30.5 On the initiative

The initiative page shows the latest closed review's decision, when it was more than a
plain continue: "Q4 2026 review: speed up, priority 1", with the reason. The detail's
`realignment` field carries it (chapter 13.3).

## 30.6 Endpoints

| Method & path | Who | Purpose |
|---|---|---|
| `GET /api/v1/realignment-reviews` | readers | Reviews, newest first, with counts, the suggested name and whether the caller may start one |
| `POST /api/v1/realignment-reviews` | deciders | Start a review (`title` optional); `409 REVIEW_ALREADY_OPEN` |
| `GET /api/v1/realignment-reviews/:id` | readers | The review: rows, objectives with nothing in delivery, counts and what the caller may do |
| `PUT /api/v1/realignment-reviews/:id/initiatives/:initiativeId` | deciders | `{ priority, decision, reason }`; `404 INITIATIVE_NOT_IN_REVIEW`, `409 REVIEW_CLOSED` |
| `POST /api/v1/realignment-reviews/:id/continue-rest` | deciders | Continue, at the current priority, for every initiative not yet decided |
| `POST /api/v1/realignment-reviews/:id/close` | deciders | `{ summary }`; carries the decisions out |
| `DELETE /api/v1/realignment-reviews/:id` | deciders | Discard an open review; `409 REVIEW_CLOSED` |

Readers are the Strategy Office, administrators, the MD/CEO and the Board
(`REALIGNMENT_READER_ROLES`); deciders the Strategy Office and the MD/CEO
(`REALIGNMENT_DECIDER_ROLES`).

## 30.7 Data

`RealignmentReview` (plan, title, `OPEN`/`CLOSED`, who opened and closed it and when, the
summary) and `RealignmentDecision` (one per review and initiative: priority, decision,
reason, who decided and when; at closing also the priority and status before, the status
after and the signals). Both have row-level security; CHECK constraints keep the status,
decision and priority (1–5) valid, and an open review has no closing date.

## 30.8 In the Board pack

When a month or quarter is locked, its snapshot keeps every review closed since the
previous board period was locked (slice 51h, ADR-078). The Quarterly Board pack's
**Quarterly review decisions** section, on by default, shows each review's counts and
summary and the decisions that changed something; for the Board, sensitive initiatives are
counted but not named (chapter 22.3). Close the review before locking the quarter's last
month, so its decisions go in that quarter's pack.

## 30.9 Not yet

- Quarters are calendar quarters, whatever the organisation's financial year.
