# 33. Board oversight

Management alone sets and changes a company's strategy and work. Boards oversee it: they
see everything at any time and question or comment on anything, especially when they think
an intervention is needed (slices 56b, 56b2 and 56e, ADR-070 and ADR-071). Oversight covers the strategy:
the plan, its pillars and objectives, their KPIs, and the initiatives and tasks that deliver
them. This holds for a company's own Board and
for a group looking into its subsidiaries (chapter 32).

## 33.1 Threads

A **thread** is about one subject:

| Subject | Where it is shown | Who hears of a new thread |
|---|---|---|
| `PLAN`: the strategic plan as a whole | Plan → Questions | The Strategy Office |
| `ELEMENT`: a pillar, objective or any strategy level | Strategy map, under the element's panel | Its owner and sponsor |
| `KPI`: a measure on an objective | Strategy map, the Questions button on the KPI's row | The KPI's owner and the objective's owner |
| `INITIATIVE` | The initiative's Conversation tab, among its monthly updates (33.8) | Its owner and sponsor |
| `TASK`: a task in an initiative's milestone | The initiative's Milestones tab, the Questions button on the task's row | Who holds the task and the initiative's owner |

Each thread is one of three kinds:

| Kind | Who may start it | What follows |
|---|---|---|
| Comment | Anyone who can see the subject | Replies only; it needs no answer and is never closed |
| Question | Anyone who can see the subject | Management answers; whoever asked closes it |
| Intervention | The Board (role `BOARD`, so also *group board*), and a *group executive* in a group view unless the rules say otherwise (chapter 7.8) | As a question, and the MD/CEO is told too |

The company's own MD/CEO runs the company, so asks questions rather than raising
interventions (`mayIntervene` in `@sims/contracts`).

A question or intervention is:

- **Open** (*Waiting for an answer*) until someone other than the asker replies;
- **Answered** once they have;
- **Closed** when its asker, or the Strategy Office on their behalf, closes it. A closed
  thread takes no more replies (`409 THREAD_CLOSED`): a follow-up is a new question.

Threads change nothing on their subject. Nobody approves anything through them.

**Answer times (slice 56e).** Each question and intervention carries `answerBy`: when it
was asked plus the rules' answer time (14 days for a question, 7 for an intervention, by
default). An open one past it is **overdue** (`overdue: true`). Every day the overdue ones
not yet escalated go, once, to every active MD/CEO and Strategy Office member and to the
people on the subject (never the asker), as alerts reading "A question has waited 20 days
for an answer: …", audited as `THREAD_ESCALATED`. An answer stops the clock.

## 33.2 Who sees what

A thread is seen by whoever can see its subject, with the subject's own rules:

- The plan, strategy elements and KPIs: every member.
- Initiatives and their tasks: as before, so the Board does not see a sensitive initiative,
  its tasks or their threads (`404`), and they are left out of its Board questions.

Oversight covers **the strategic part only**: the plan, its elements and KPIs, and the
initiatives and tasks that deliver it. Projects and meetings (chapters 26 and 27) are run by management outside
the strategy, so they have no threads, and the Board still does not see them.

Someone in a group view sees what their group role sees in that company, and may take part
in threads there (`@AllowInGroupView()`); their words are marked **from the group**.

## 33.3 Alerts

New threads and replies raise alerts (subject `QUESTION`) for the people on the subject
(table above), for the asker when someone replies, and for every active MD/CEO when an
intervention is raised. The person who wrote it is never alerted. Alerts go only to active
members of that company: people looking in from the group follow their questions on the
Board questions page.

## 33.4 API

| Endpoint | What |
|---|---|
| `GET /api/v1/threads?subjectType=PLAN\|ELEMENT\|KPI\|INITIATIVE\|TASK&subjectId=…` | The threads on a subject, newest first, and `can: { comment, question, intervention }`. `404 SUBJECT_NOT_FOUND` when the caller cannot see it |
| `POST /api/v1/threads` | `{ subjectType, subjectId, kind, body }`. `201` with the thread. `403 CANNOT_INTERVENE` for an intervention from someone who may not raise one |
| `POST /api/v1/threads/{id}/replies` | `{ body }`. `409 THREAD_CLOSED` once closed |
| `POST /api/v1/threads/{id}/close` | The asker or the Strategy Office (`403 NOT_ASKER`); comments are not closed (`409 NOT_A_QUESTION`) |
| `GET /api/v1/initiatives/{id}/conversation` | The initiative's Conversation (33.8): its submitted updates and its threads in one list, oldest first, and `can` as above. `404` when the caller cannot see the initiative |
| `GET /api/v1/questions?status=OPEN\|ANSWERED\|CLOSED\|ALL` | Board questions: every question and intervention the caller can see (default open), with counts per status, of open interventions and of overdue ones, and the rules' answer times (`answerWithinDays`) |

A thread (`ThreadView`) carries its kind, status (null for a comment), subject (type, id,
label and app link), body, author, whether it came from the group, replies, who closed it
and when, `answerBy` and `overdue`, and `can: { reply, close }`.

Audit events: `THREAD_STARTED`, `THREAD_REPLIED` and `THREAD_CLOSED` (with `onBehalf`
when the Strategy Office closes someone else's), recorded against the subject.

## 33.5 Data

Threads are `Comment` rows (chapter 3): `entityType` is `StrategicPlan`,
`StrategyElement`, `Kpi`, `Initiative` or `Task`; the top comment has `kind` `COMMENT`,
`QUESTION` or `INTERVENTION` and no parent; replies are `COMMENT`s under it. Closing sets
`resolvedAt` and the new `resolvedById`; escalating an overdue one sets `escalatedAt`
(migration `…_oversight_rules`). A new index on `(organisationId, kind,
resolvedAt)` serves Board questions. Migration `…_board_oversight`.

## 33.6 Matters arising in the Board pack

When a reporting period locks, its snapshot (chapter 22) also freezes the **matters
arising** (`captureMatters` in `modules/questions/matters-arising.ts`): every question and
intervention still open or answered, and those closed since the board period began (the
quarter by default; chapter 7.8). Each keeps its
kind, status, subject label, who asked and when, the question, the latest answer from
someone other than the asker (and who gave it), and when it was closed.

The pack section `matters_arising` (*Matters arising: board questions*) is on by default
in the quarterly Board pack and optional in the monthly management report. It lists open
interventions first, then by status (waiting, answered, closed) and date asked, with the
counts per status, six to a page. For the **Board**, matters on a sensitive initiative or
its tasks are left out, as everywhere else in the pack. Snapshots taken before slice 56b2
have no matters: the section prints empty.

| Format | What |
|---|---|
| PDF and preview | A table: raised (kind, status, who and when), about, question, answer |
| PowerPoint | The same table, one slide per page |
| Excel | A *Matters arising* sheet: kind, status, about, question, asked by, asked on, answer, answered by, closed on |

## 33.7 Not yet

- Nothing further on review rhythms: the reporting line (chapter 7.9) and cycles every two
  weeks (7.10) are set in the rules.
- An overdue question goes one step, to the MD/CEO and the Strategy Office; it does not
  climb the escalation ladder to the Board.
- A Questions button on tasks in the Plan page's Tasks tab: for now, tasks are asked about
  from their initiative's Milestones tab.

## 33.8 An initiative's conversation

Initiatives, objectives and tasks are reviewed by the Strategy Office and, where needed,
agreed by management. The MD/CEO and the Board see everything and may comment at any time.
So that they can follow an initiative without going through each place it is discussed,
its **Conversation** tab (slice 59, ADR-082) puts it all in one stream, oldest first:

- **Each monthly update**, once submitted (drafts are left out): the cycle, health,
  claimed and verified progress, the narrative and next steps, whether it needs a
  decision, who sent it, and the review steps it has passed (checked by the line manager,
  verified by the Strategy Office, confirmed by the sponsor), each with its date.
- **The talk on each update**: the challenges, responses and comments between the owner,
  the Strategy Office and the sponsor (chapter 14), under the update they are about.
- **The threads** on the initiative (33.1): the comments, questions and interventions from
  the MD/CEO, the Board and management, with their replies, **Reply** and **Close**.

The box to start a comment, question or intervention sits at the bottom. The tab replaced
the initiative's Questions tab; old links (`?tab=questions`) open it.

Nothing new is shared and nothing is stored twice. The endpoint reads the threads and the
updates already kept (`Comment` rows on `Initiative` and on `StatusUpdate`), and whoever
can see the initiative sees all of it: a Board member does not see a sensitive initiative,
so gets `404`. Commenting or challenging on an update still happens on the update itself
(My updates, Update reviews); the Conversation shows it.

Objectives, KPIs and tasks keep their Questions panel and button for now; the same stream
for them is the next slice.
