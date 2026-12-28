# 33. Board oversight

Management alone sets and changes a company's strategy and work. Boards oversee it: they
see everything at any time and question or comment on anything, especially when they think
an intervention is needed (slices 56b and 56b2, ADR-070). Oversight covers the strategy:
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
| `INITIATIVE` | The initiative's Questions tab | Its owner and sponsor |
| `TASK`: a task in an initiative's milestone | The initiative's Milestones tab, the Questions button on the task's row | Who holds the task and the initiative's owner |

Each thread is one of three kinds:

| Kind | Who may start it | What follows |
|---|---|---|
| Comment | Anyone who can see the subject | Replies only; it needs no answer and is never closed |
| Question | Anyone who can see the subject | Management answers; whoever asked closes it |
| Intervention | The Board (role `BOARD`, so also *group board*), and a *group executive* in a group view | As a question, and the MD/CEO is told too |

The company's own MD/CEO runs the company, so asks questions rather than raising
interventions (`mayIntervene` in `@sims/contracts`).

A question or intervention is:

- **Open** (*Waiting for an answer*) until someone other than the asker replies;
- **Answered** once they have;
- **Closed** when its asker, or the Strategy Office on their behalf, closes it. A closed
  thread takes no more replies (`409 THREAD_CLOSED`): a follow-up is a new question.

Threads change nothing on their subject. Nobody approves anything through them.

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
| `GET /api/v1/questions?status=OPEN\|ANSWERED\|CLOSED\|ALL` | Board questions: every question and intervention the caller can see (default open), with counts per status and of open interventions |

A thread (`ThreadView`) carries its kind, status (null for a comment), subject (type, id,
label and app link), body, author, whether it came from the group, replies, who closed it
and when, and `can: { reply, close }`.

Audit events: `THREAD_STARTED`, `THREAD_REPLIED` and `THREAD_CLOSED` (with `onBehalf`
when the Strategy Office closes someone else's), recorded against the subject.

## 33.5 Data

Threads are `Comment` rows (chapter 3): `entityType` is `StrategicPlan`,
`StrategyElement`, `Kpi`, `Initiative` or `Task`; the top comment has `kind` `COMMENT`,
`QUESTION` or `INTERVENTION` and no parent; replies are `COMMENT`s under it. Closing sets
`resolvedAt` and the new `resolvedById`. A new index on `(organisationId, kind,
resolvedAt)` serves Board questions. Migration `…_board_oversight`.

## 33.6 Matters arising in the Board pack

When a reporting period locks, its snapshot (chapter 22) also freezes the **matters
arising** (`captureMatters` in `modules/questions/matters-arising.ts`): every question and
intervention still open or answered, and those closed since the period began. Each keeps its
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

- An unanswered question moving up the escalation ladder after a set number of days, with
  the answer time set in governance set-up (56e).
- Choosing the review rhythms, the reporting line and who may intervene in set-up (56e).
- A Questions button on tasks in the Plan page's Tasks tab: for now, tasks are asked about
  from their initiative's Milestones tab.
