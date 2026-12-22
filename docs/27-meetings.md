# 27. Meetings

A meeting can be about anything: a project review, a year-end party committee, a retreat
(ADR-049). It does not belong to a department, a workstream or a project. It belongs to
the people picked to be part of it.

**Meetings** is in the sidebar under My work, for everyone. A project page also lists the
meetings about that project that the viewer is part of. The Strategy Office keeps a
**register** of every meeting (27.2).

Everyone's **designation** (job title) shows beside their name on action items, project
tasks and attendee lists, so a review shows who holds each action and in what capacity
(27.3).

## 27.1 Who does what

- **Who schedules**: anyone in SIMS. Whoever schedules it names the meeting and chooses
  its **chair** (themselves, if they leave it empty).
- **A meeting has**:
  - a **name** and a **date**;
  - optional start and end **times**, in the organisation's time zone;
  - an optional **place** or video link;
  - an optional **agenda**;
  - **attendees**, who must have joined SIMS;
  - a **Confidential** tick (see 27.2).
- **About a project**: optional. The person scheduling can link one of the projects they
  can see, open or not. Linking a project **does not** show the meeting to the project's
  team.
- **Who sees it**: the meeting's own people:
  - its chair;
  - whoever scheduled it;
  - its attendees;
  - anyone given one of its action items, so they can see where the action came from.

  The Strategy Office also reads it, unless it is confidential (27.2). Nobody else sees it,
  including a linked project's owner. To anyone else, the meeting does not exist
  (`404 MEETING_NOT_FOUND`).
- **Who runs it**: the chair and whoever scheduled it. They can:
  - change its details or project;
  - set it to **Held** or **Cancelled**;
  - change the attendees and, once it is held, tick **who came**;
  - write the minutes, upload files and give out action items.
- **Minutes**: typed on the meeting page, or uploaded as files. Files have the same types
  and size limit as evidence. Writing the minutes of a scheduled meeting marks it as held.
  A file can be removed by whoever uploaded it, or by whoever runs the meeting.
- **Action items**: given to anyone in SIMS, or to someone invited who has not joined yet,
  with a due date and notes.
  - The person given an action item finds it in **My work → Action items from meetings**,
    and changes its status there or on the meeting page.
  - Only whoever runs the meeting can change or remove an action item.
  - Someone invited but not joined yet is emailed. They get the action item when they join.
- **Deleting a meeting** deletes its attendee list, minutes files and action items too.
  The confirmation says how many action items will go.

## 27.2 The Strategy Office's register

The Strategy Office and administrators get an **All meetings** view on the Meetings page.
It lists every meeting in the organisation, latest first, with:

- the date and times, the chair and who scheduled it, and the project, if any;
- attendees, open action items and how many are **overdue**;
- whether minutes were recorded, and the status.

They can open and read any meeting that is not confidential. A note at the top says they
are reading it from the register. They cannot change it: only its chair and whoever
scheduled it run it. "Your meetings" still lists only the meetings they are part of.

**Confidential meetings.** Whoever schedules a meeting, or runs it later, can tick
**Confidential**, for example for a staff welfare panel. A confidential meeting is still
listed in the register with its title, date, chair, who scheduled it, status and action
counts. Its agenda, minutes, files and action items stay with its own people. It does not
open from the register.

## 27.3 Designations

A designation is a member's job title, such as "Head, Human Resources".

- **When joining**, the invitation page asks for it. It is pre-filled with what the
  inviter typed, and the person can correct it.
- **Later**, anyone can change their own from the account menu: **Your designation**.
- Administration can still set it for anyone, as before.

It shows beside the person's name wherever work is reviewed: "Kemi Ade, Head, HR" on a
meeting's action items, on project tasks and in attendee lists.

## 27.4 Endpoints

| Method & path | Who | Purpose |
|---|---|---|
| `GET /api/v1/meetings` | anyone | The meetings the caller is part of, latest first. `?projectId=` keeps only meetings about that project. |
| `POST /api/v1/meetings` | anyone | Schedule a meeting. Body: title, `meetingDate`, `startTime`, `endTime`, location, agenda, `projectId`, `chairId`, `attendeeIds`, `confidential` |
| `GET /api/v1/meetings/register` | Strategy Office, administrators | Every meeting, with who scheduled it, `overdueActions`, `confidential` and `canOpen` |
| `GET /api/v1/meetings/{id}` | its people; the Strategy Office unless confidential | Attendees and attendance, minutes, files, action items. `partOf` is false when read from the register. `project.canOpen` says whether the caller can open the project. |
| `PATCH /api/v1/meetings/{id}` | chair, scheduler | Change details, `projectId`, `status`, `minutes` or `confidential` |
| `DELETE /api/v1/meetings/{id}` | chair, scheduler | Delete it with its action items (`204`) |
| `PUT /api/v1/meetings/{id}/attendees` | chair, scheduler | Replace the whole list. Each person has `attended`: true, false or null. |
| `POST /api/v1/meetings/{id}/actions` | chair, scheduler | Add an action item: title, assignee or invitee, due date, notes |
| `PATCH /api/v1/meeting-actions/{id}` | chair, scheduler; its holder for `status` only | Change an action item |
| `PUT /api/v1/meeting-actions/{id}/response` | its holder, chair, scheduler | Write the action item's latest response; empty clears it (chapter 13.11) |
| `DELETE /api/v1/meeting-actions/{id}` | chair, scheduler | Remove an action item |
| `POST /api/v1/meetings/{id}/files` | chair, scheduler | Upload minutes (multipart field `file`) |
| `GET /api/v1/meeting-files/{id}/download` | whoever can read the meeting | Download a file |
| `DELETE /api/v1/meeting-files/{id}` | uploader, chair, scheduler | Remove a file |
| `GET /api/v1/meetings/import/template` | anyone | The one-sheet template |
| `POST /api/v1/meetings/import/preview` | anyone | Check a filled-in sheet without changing anything |
| `POST /api/v1/meetings/import` | anyone | Add every row at once, or nothing (`422 IMPORT_HAS_ERRORS`) |
| `PUT /api/v1/me/designation` | anyone | Set their own designation (`jobTitle`; empty clears it) |

Audit actions:

- `MEETING_SCHEDULED`, `MEETING_UPDATED`, `MEETING_HELD`, `MEETING_CANCELLED`,
  `MEETING_RESCHEDULED`, `MEETING_MINUTES_RECORDED`
- `MEETING_ATTENDEES_SET`
- `MEETING_ACTION_ADDED`, `MEETING_ACTION_UPDATED`, `MEETING_ACTION_STATUS_CHANGED`,
  `MEETING_ACTION_REMOVED`, `MEETING_ACTION_RESPONSE_WRITTEN`
- `MEETING_FILE_UPLOADED`, `MEETING_FILE_REMOVED`
- `MEETING_DELETED`, `MEETINGS_IMPORTED`
- `MEMBER_DESIGNATION_CHANGED`, when someone changes their own designation

`POST /invitations/accept` takes an optional `jobTitle`: the person's own designation. If
it is left out, the inviter's is kept.

`GET /me/work` lists two things:

- `meetings`: those the caller chairs, scheduled or attends, from two weeks ago on, not
  cancelled.
- `meetingActions`: the caller's open action items, soonest due first.

## 27.5 Upload from one sheet

**Upload meetings sheet** on the Meetings page opens a page like the other uploads. The
template has a **Meetings** sheet and a "How to fill" sheet with example rows.

- A row names a meeting and, often, an action item from it.
- The meeting's details go on its first row.
- Whoever uploads the sheet is recorded as having scheduled every meeting in it.

| Column | Notes |
|---|---|
| Meeting title | On every row of the meeting |
| Date | Required on the meeting's first row; later rows may leave it empty |
| Start time, End time | `09:30`, `2pm` or a time cell. The meeting must end after it starts. |
| Location or link | First row only |
| Chair email | Someone who has joined; the uploader if empty |
| Attendee emails | People who have joined, separated by commas. May be spread over several rows. |
| Project code (optional) | For example `PRJ-001`: an open project the uploader can see. Empty for anything else. |
| Action item | Empty on a row that only adds the meeting |
| Action given to (email) | Joined or invited. Each invited person gets one email listing all their action items. |
| Action due date | A date |
| Notes | The agenda on a meeting row, or the action's notes |

**Meetings already in SIMS.** A meeting the uploader already runs, with the same title and
date, is left as it is. New action items for it are added. A row that tries to change its
details is a problem.

## 27.6 Data

`Meeting`, `MeetingAttendee` and `MeetingAction` are tenant tables with row-level security
(migration `…_meetings`).

- `Meeting.projectId` is optional. Deleting the project clears it.
- `Meeting.confidential` (migration `…_meeting_confidential`) keeps it out of the
  Strategy Office's reading.
- Times are stored as `HH:MM` text. The database refuses a malformed time, or one that ends
  before it starts.
- An action item has a member or an invitation as its holder, never both.
- Minutes files are `Document` rows with `entityType` `Meeting`.
- When an invitee joins, their waiting action items move to them, as tasks and initiatives
  do.

## 27.7 Coming next

Meetings and action items are in the reminder emails (chapter 25): the chair and attendees are reminded the day before, and action items appear in the due-soon email and, overdue or due that week, in the weekly email. Overdue action items, by holder and department, and the register's figures are in Oversight (16.5). Overdue action items go to the chair and whoever scheduled the meeting, then to the Strategy Office except for confidential meetings (25.3).

The chair and whoever scheduled the meeting can move an action item's due date (the calendar button on its row), with an optional reason kept in the audit log (`MEETING_ACTION_DUE_DATE_MOVED`); its holder changes only its status. The first date and the number of moves stay on record and show on the row, and the overdue follow-up starts again from the new date.
