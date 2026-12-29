# 26. Projects

Projects are work delivered **outside the strategic plan**: a new business launch, an office
move or a system rollout (ADR-046). They have their own records and permissions and are
**never counted** in pillar health, Performance & benefits, the strategy map or Board packs.

A project is split into **workstreams**: one per department taking part (from
Administration → Departments) or any team. Each workstream has a **lead** and its own
**tasks**. A task can be flagged as a **key milestone**: a date the whole project watches.

## 26.1 Who does what

| Who | Can |
|---|---|
| Strategy Office, administrators | Create projects (numbered PRJ-001, PRJ-002…), give them an owner, sponsor and approver, change anything, delete; choose who else may create projects |
| Roles the Strategy Office ticks | Create projects. They own what they create unless they name an owner, and always keep sight of it |
| The project's owner | Edit name, description, dates and stage; add, rename and remove workstreams; manage every task; upload the plan in bulk |
| A workstream's lead | Add, edit and remove that workstream's tasks |
| The person a task is given to | Change its status (To do, In progress, Done, Blocked) |
| The project's approver | See the project; decide its resource requests within the rules' limit (26.5) |
| MD/CEO | See every project |
| Whoever created a project | See it |
| Everyone else | See the projects they own, sponsor, approve, lead a workstream in or have a task in |

**Who can create projects** is set in Administration → **Projects** (ADR-047): a tick per
role. The Strategy Office and administrators are always ticked. The Strategy Office sees
every project as soon as it is created, and each project page shows who created it.

The owner and task assignees can be **people invited who have not joined yet**: they are
emailed what was given to them and get it when they join, exactly as for initiatives
(ADR-040). Workstream leads must have joined.

A **completed** or **cancelled** project takes no more planning (`409 PROJECT_CLOSED`) until
its stage is set back to Active.

## 26.2 Health and progress

Worked out from the tasks every time a project is read, never stored:

- **Progress**: share of tasks done (per workstream and for the project).
- **Delayed (red)**: a key milestone is overdue, the end date has passed with work left, or
  a quarter or more of the tasks are overdue.
- **At risk (amber)**: any task overdue or blocked.
- **On track (green)** otherwise; **Unknown** before there are tasks and once cancelled;
  green once completed.

## 26.3 Endpoints

| Method & path | Who | Purpose |
|---|---|---|
| `GET /api/v1/projects` | any member | The projects they can see, with health, progress, task counts and the next key milestone; `can.create` |
| `POST /api/v1/projects` | Strategy Office, Admin, ticked roles | Create, with owner (or `ownerInvitationId`), sponsor and dates; `403 NOT_ALLOWED` for other roles |
| `GET /api/v1/project-settings` | Strategy Office, Admin | `creatorRoles` (always-allowed ones included) and `alwaysAllowed` |
| `PUT /api/v1/project-settings` | Strategy Office, Admin | `{ "creatorRoles": [...] }`; the always-allowed roles are kept regardless; audited as `PROJECT_SETTINGS_CHANGED` |
| `GET /api/v1/projects/{id}` | who can see it | The project with workstreams, tasks and what the caller may do (`can`) |
| `PATCH /api/v1/projects/{id}` | owner, Strategy Office | Edit or change stage; owner and sponsor by the Strategy Office only (`403 NOT_ALLOWED`) |
| `DELETE /api/v1/projects/{id}` | Strategy Office, Admin | Delete with its workstreams and tasks (`204`) |
| `POST /api/v1/projects/{id}/workstreams` | owner, Strategy Office | `departmentId` and/or `name`, `leadId`; the name defaults to the department's (`409 WORKSTREAM_EXISTS`) |
| `PATCH` / `DELETE /api/v1/workstreams/{id}` | owner, Strategy Office | Rename, change lead; remove only when empty (`409 WORKSTREAM_NOT_EMPTY`) |
| `POST /api/v1/projects/{id}/tasks` | owner, Strategy Office, the workstream's lead | Add a task: `workstreamId`, title, assignee, start, due, `isMilestone`, notes |
| `PATCH` / `DELETE /api/v1/project-tasks/{id}` | as above; the assignee for `status` only | Edit, move to another workstream, complete, remove |
| `PUT /api/v1/project-tasks/{id}/response` | whoever may change its status | Write the task's latest response; empty clears it (chapter 13.11) |
| `GET /api/v1/projects/{id}/import/template` | owner, Strategy Office | The one-sheet Excel template, the project's workstreams filled in |
| `POST /api/v1/projects/{id}/import/preview` | owner, Strategy Office | Check a filled-in sheet; changes nothing |
| `POST /api/v1/projects/{id}/import` | owner, Strategy Office | Add every row at once, or nothing (`422 IMPORT_HAS_ERRORS`) |

`GET /me/work` lists the caller's open **project tasks** and the **projects they own**. Every
change is audited (`PROJECT_CREATED`, `PROJECT_UPDATED`, `PROJECT_STATUS_CHANGED`,
`PROJECT_DELETED`, `WORKSTREAM_ADDED`/`CHANGED`/`REMOVED`, `PROJECT_TASK_ADDED`/`UPDATED`/
`COMPLETED`/`REMOVED`, `PROJECT_TASK_RESPONSE_WRITTEN`, `PROJECT_IMPORTED`).

## 26.4 Bulk upload from one sheet

The template has a **Tasks** sheet and a "How to fill" sheet listing the organisation's
departments. One row per task:

| Column | Notes |
|---|---|
| Workstream (department or team) | Required. A new name adds the workstream; a department's name links it to that department |
| Workstream lead email | Someone who has joined; once per workstream. Differs from an existing lead → a problem (change it on the page) |
| Task | Empty on a row that only adds a workstream |
| Assignee email | Joined or invited; someone invited is emailed once, listing all their tasks |
| Start date, Due date | Dates, `2027-06-30` or `30/06/2027`; due before start is a problem |
| Key milestone (yes/no) | yes, no or empty |
| Notes | Up to 2,000 characters |

Each row is shown as **Will be added**, **Already there** (same task name in the same
workstream, left as it is) or **Problem**, with the problems in plain words. At most 1,000
rows at a time.

## 26.5 Budget and resources

Each project has a **Budget & resources** section below its workstreams (ADR-048).

- **Budget lines**: one per category (Staffing, Technology, Premises…), with the amount
  budgeted and what has been spent so far. The owner and the Strategy Office keep them and
  record spend.
- **Resources**: what the project needs (people, equipment, software, funding, space,
  services or other), with quantity, total cost, a needed-by date, the workstream it is for,
  the budget line that pays for it and why it is needed. The owner and the Strategy Office
  request for any workstream or the whole project; a **workstream lead** requests for their
  own workstream.
- The project's **approver** or the **MD/CEO** approves or declines each request, with an
  optional note (26.5.1). Whoever requested it (or the owner) then **marks it secured** once
  it is in hand. A request can be
  changed or withdrawn only while it waits; a declined one can be removed.
- **Totals**: budgeted, spent, **committed** (approved, not yet secured), **remaining**
  (budgeted − spent − committed) and the cost waiting for a decision. A line or the project is
  **over budget** when spent and committed together pass its budget; the remaining figure
  turns red and the page says so. A resource is **late** when its needed-by date has passed
  before it is secured.
- Each project card in the list shows the share of the budget used and how many requests
  wait for approval.

Nothing can be changed once the project is completed or cancelled (`409 PROJECT_CLOSED`).

| Method & path | Who | Purpose |
|---|---|---|
| `GET /api/v1/projects/{id}/budget` | who can see the project | Lines, resources, totals, the workstreams the caller may request for, and `can` |
| `POST /api/v1/projects/{id}/budget-lines` | owner, Strategy Office | Add a line (`409 BUDGET_LINE_EXISTS` for a category already there) |
| `PATCH` / `DELETE /api/v1/budget-lines/{id}` | owner, Strategy Office | Change amounts or record spend; removing a line keeps its resources, unlinked |
| `POST /api/v1/projects/{id}/resources` | owner, Strategy Office, a lead for their workstream | Request a resource |
| `PATCH` / `DELETE /api/v1/project-resources/{id}` | the requester, owner, Strategy Office | Change while waiting (`409 RESOURCE_DECIDED` after); withdraw while waiting or after a decline |
| `POST /api/v1/project-resources/{id}/decision` | whoever it goes to (26.5.1), never its requester | `{ "decision": "APPROVED" \| "DECLINED", "note" }`; `403` names who decides it |
| `POST /api/v1/project-resources/{id}/secure` | the requester, owner, Strategy Office | Mark an approved resource secured |
| `GET /api/v1/projects/{id}/budget/import/template` | owner, Strategy Office | The one-sheet Excel template, the project's budget lines filled in |
| `POST /api/v1/projects/{id}/budget/import/preview` | owner, Strategy Office | Check a filled-in sheet; changes nothing |
| `POST /api/v1/projects/{id}/budget/import` | owner, Strategy Office | Add every row at once, or nothing (`422 IMPORT_HAS_ERRORS`) |

Audited as `BUDGET_LINE_ADDED`/`CHANGED`/`REMOVED`, `BUDGET_SPEND_RECORDED`,
`RESOURCE_REQUESTED`/`CHANGED`/`WITHDRAWN`/`APPROVED`/`DECLINED`/`SECURED`/`REROUTED` and
`BUDGET_IMPORTED`.

### 26.5.1 Who decides a request (slice 51i)

Each project may name an **approver** (ADR-079): a manager below the MD/CEO, picked by
department, such as the ED, Finance. The Strategy Office names them when it creates the
project or under **Edit**; `approverId` on `POST` / `PATCH /api/v1/projects`. With none, the
MD/CEO decides every request.

The limit is in the rules, **Administration → Decision rights → Project resource requests**
(chapter 7.11): by default the approver decides a request costing up to 10% of the project's
budget, and the MD/CEO anything larger.

- **Nobody decides their own request.** If the approver asked, has left, or there is none,
  the MD/CEO decides. If an MD/CEO asked and there is no other, the approver decides, or
  else the Strategy Office.
- Each request shows **Goes to …** and why, for example "It costs ₦4,000,000 (8% of the
  project's budget), within the approver's limit of 10%" (`decider` in the budget view).
- A waiting request is **sent on** when its cost, the project's budget or the approver
  changes, or the approver leaves; the new decider is alerted (chapter 28) and it is
  audited as `RESOURCE_REROUTED`.
- The Strategy Office still sees every request and decision. Requests sent before slice 51i
  stay with it.

### Budget upload from one sheet

**Upload budget sheet** opens a page like the task upload. The template has a **Budget and
resources** sheet (with drop-downs for the row type and resource type) and a "How to fill"
sheet with example rows and the project's workstreams. One row per budget line or resource:

| Column | Budget row | Resource row |
|---|---|---|
| Row type | `Budget` | `Resource` |
| Budget category | Required; the line's name | Optional; the line that pays for it (may be added further down the same sheet) |
| Resource needed | — | Required |
| Resource type | — | People, Equipment, Software, Funding, Space, Services or Other |
| Quantity | — | A whole number, 1 if empty |
| Amount | The amount budgeted (required) | The total cost |
| Spent so far | Optional | — |
| Needed by | — | A date |
| Workstream | — | One of the project's workstreams |
| Notes | The line's notes | Why it is needed |

A budget category or resource already in the project (same name) is shown as **Already
there** and left as it is. Each uploaded resource goes to whoever decides it at the new
budget, like any other request.

## 26.6 Meetings

Meetings are not part of a project (chapter 27). A meeting can be about a project, and the
project page then lists the meetings about it **that the viewer is part of**, with
**Schedule a meeting** (the project already chosen). Linking a meeting to a project does
not show it to the project's team.

## 26.7 Data

`Project`, `ProjectWorkstream` and `ProjectTask` are tenant tables with row-level security
(migration `…_projects`). The ticked roles are `Organisation.projectCreatorRoles` (migration `…_project_creators`). The database refuses an end or due date before the start, and
an owner or assignee who is both a member and an invitation. Removing a department leaves
its workstreams in place, unlinked.

`ProjectBudgetLine` and `ProjectResource` (migration `…_project_budget_resources`) are
tenant tables with row-level security. The database refuses negative amounts, a quantity
below 1, and a decision date on a request still waiting (or none on one decided).
`Project.approverId` and who decides each request (`ProjectResource.deciderLevel`,
`deciderId`, `deciderReason`, `sentBeforeApprovers`) come with migration `…_project_approvers` (ADR-079).

## 26.8 Coming next

Project tasks are in the reminder emails (chapter 25) from slice 48a, running projects,
their overdue work and the view by department are in Oversight (16.5) from slice 48b, and
overdue tasks are passed on for follow-up (25.3) from slice 48c.

**Moving a due date** (slice 48c): whoever may edit a task (its part's lead, the project's
owner, the Strategy Office) changes its date from the calendar button on its row, with an
optional reason kept in the audit log (`PROJECT_TASK_DUE_DATE_MOVED`). The first date is
kept (`firstDueDate`) and moves are counted (`dueDateMoves`); the row then says "moved
from 10 Dec 2026, 2 moves". The same applies to plan tasks on an initiative (whoever may
edit the initiative; `TASK_DUE_DATE_MOVED`) and to meeting action items (27.7).
