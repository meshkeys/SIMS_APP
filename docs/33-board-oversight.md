# 33. Board oversight

Management alone sets and changes a company's strategy and work. Boards oversee it: they
see everything at any time and question or comment on anything, especially when they think
an intervention is needed (slice 56b, ADR-070). Oversight covers the strategy: the plan,
its pillars and objectives, and the initiatives that deliver them. This holds for a company's own Board and
for a group looking into its subsidiaries (chapter 32).

## 33.1 Threads

A **thread** is about one subject:

| Subject | Where it is shown | Who hears of a new thread |
|---|---|---|
| `PLAN`: the strategic plan as a whole | Plan → Questions | The Strategy Office |
| `ELEMENT`: a pillar, objective or any strategy level | Strategy map, under the element's panel | Its owner and sponsor |
| `INITIATIVE` | The initiative's Questions tab | Its owner and sponsor |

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

- The plan and strategy elements: every member.
- Initiatives: as before, so the Board does not see a sensitive initiative or its threads
  (`404`), and they are left out of its Board questions.

Oversight covers **the strategic part only**: the plan, its elements and the initiatives
that deliver it. Projects and meetings (chapters 26 and 27) are run by management outside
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
| `GET /api/v1/threads?subjectType=PLAN\|ELEMENT\|INITIATIVE&subjectId=…` | The threads on a subject, newest first, and `can: { comment, question, intervention }`. `404 SUBJECT_NOT_FOUND` when the caller cannot see it |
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
`StrategyElement` or `Initiative`; the top comment has `kind` `COMMENT`,
`QUESTION` or `INTERVENTION` and no parent; replies are `COMMENT`s under it. Closing sets
`resolvedAt` and the new `resolvedById`. A new index on `(organisationId, kind,
resolvedAt)` serves Board questions. Migration `…_board_oversight`.

## 33.6 Not yet

- Threads on KPIs and tasks (56b2).
- Open and recently answered questions in the quarterly Board pack, as *matters arising*
  (56b2).
- An unanswered question moving up the escalation ladder after a set number of days (56b2).
- Choosing the review rhythms, the reporting line and who may intervene in set-up (56e).
