# 28. Alerts

When someone changes work you are part of, SIMS tells you, in the app and by email
(ADR-054). This covers plan tasks, project tasks, meeting action items and initiatives.
Whoever made the change is not told.

The **bell** sits beside the SIMS name at the top of the sidebar (and in the top bar on a
phone). It shows how many alerts are unread and opens **Alerts**. Alerts has no sidebar entry of its
own: the bell is the way in (ADR-062).

## 28.1 Who is told

| When this changes | These people are told |
|---|---|
| A plan task | Whoever holds it, and the initiative's owner and sponsor |
| An initiative | Its owner, sponsor and benefits owner, and whoever holds its open tasks |
| A project task | Whoever holds it, its part's lead, and the project's owner and sponsor |
| A meeting action item | Whoever holds it, the meeting's chair and whoever scheduled it |
| A project resource request (slice 51i) | Whoever decides it, when it is sent or comes to them ("asked for it; it is yours to decide", "sent it on; it is yours to decide"); whoever asked and the project's owner when it is decided ("approved it", "declined it (note)") |

- If a change takes the work from someone (a new holder, a new owner or sponsor, a task
  moved to another part), they are told as well.
- Only people still active in the organisation are told. People invited who have not
  joined get their work-request email instead (chapter 5.6).
- Bulk uploads (chapters 12.8, 26.4, 27.5) raise no alerts, except that resource requests
  in an uploaded budget sheet go to whoever decides them, like any request (chapter 26.5).

## 28.2 What raises an alert

Each alert reads as one line, for example "Hassan Danjuma marked it Done". It also names
the item ("Project task: Book the hall"), where the item sits and when it happened.

| Change | Wording |
|---|---|
| Added | "added it" |
| Status changed | "marked it Done" |
| Due date moved | "moved the due date to 30 Oct 2026 (reason)" |
| Holder changed | "changed who holds it" |
| Other details changed | "changed its details" |
| Latest response written or cleared (chapter 13.11) | "wrote a response: “…”", "cleared the response" |
| Removed | "removed it" |
| Initiative status changed | "moved it to Active" |
| Health overridden or override removed | "set its health to Red (reason)", "removed the health override" |
| Quarterly review closed (chapter 30), to everyone on the initiative, unless it simply continues | "Q4 2026 review decided to pause it (funding moved to DIG-004); priority 2 → 3" |
| New early warning, from the daily run (chapter 7.4); to the owner and sponsor only, by SIMS | "Early warning: Falling further behind plan by about 10.1 pp a month: at this pace it turns Red around 21 Nov 2026 · 1 more sign" |

When one save changes several things, the alert lists them all, separated by commas. A
save that changes nothing raises nothing.

## 28.3 Emails

Each person chooses on the Alerts page:

| Choice | What happens |
|---|---|
| As they happen (default) | A timer runs every 2 minutes and sends what is waiting, one email per person. A burst of changes comes as one email. |
| Once a day | Sent with the daily reminders, at the hour set in Administration → Reminder emails (chapter 25.3). If the organisation turns reminder emails off, these stop too. |
| Never | No emails. The bell still shows every alert. |

- Each alert is emailed at most once.
- Alerts more than two days old are never emailed, for example after someone turns
  emails back on.
- Each email lists every change: who did what, where it sits and a link to it.
- This choice is separate from reminder emails (chapter 25), which have their own setting
  on My work.

## 28.4 Endpoints

| Method & path | Who | Purpose |
|---|---|---|
| `GET /api/v1/alerts` | anyone | Their latest 50 alerts, newest first, with `unread` and their `alertEmails` choice |
| `GET /api/v1/alerts/count` | anyone | `{ unread }`, for the bell; the web app asks every minute |
| `POST /api/v1/alerts/read` | anyone | `{ ids }` marks those read; `{}` marks all read. Returns the new count. |
| `PUT /api/v1/me/alert-emails` | anyone | `{ alertEmails: "IMMEDIATE" | "DAILY" | "OFF" }` |

Opening an alert marks it read and goes to the item.

## 28.5 Data

`Alert` stores one row per person per change. It has row-level security and holds:

- the recipient and the actor (cleared if the actor's membership is removed);
- the item: `subject` and `subjectId`;
- the words shown: `title`, `context` and `change`;
- the app `link`;
- `readAt` and `emailedAt`.

The words are fixed when the alert is written, so an alert still makes sense after the
item is renamed or removed.

`Membership.alertEmails` holds each person's choice and is checked to be one of the three
values. The timer finds organisations with emails waiting through
`sims_alert_organisations(since)`, a security-definer function, as the reminder timer does.
