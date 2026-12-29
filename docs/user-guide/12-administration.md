# 12. Administration {#administration}

**Administration** is for the Strategy Office and system administrators. It holds the
organisation's settings and **the rules SIMS follows**. Most staff never need it, but it
helps to know what is set here.

> **Important:** Rule changes follow **maker-checker**: one person proposes a change, the
> MD/CEO approves it, and every change is logged. Nobody can quietly change how health is
> worked out.

![Administration: the rules](images/admin-rules.jpg)

1. **The sections:**
   - **Strategy set-up:** vision, pillars, objectives, initiatives and tasks (chapter 4).
   - **Organisation:** name, currency, time zone and the words used.
   - **Reminder emails, PMO** (who can create projects), **RAG & health rules,
     Escalation rules, Reporting cycles, Decision rights** and **Board oversight**.
   - **Rule versions** and the **Audit log:** every change, read-only.
   - **Users & roles** and **Departments.**
   - **Group of companies** (system administrators): subsidiaries and who in the group
     can see them.
   - **Licence** (system administrators): what SIMS is licensed for.
2. **The rules in force:** the version number and when it was approved.
3. **RAG thresholds:** how far behind plan an initiative may be and still be green or
   amber. Drag the sliders, then propose the change for approval. Below them, the **health
   overrides** (for example "an overdue critical milestone forces red") can be switched on
   or off.

## Reporting cycles {#reporting-cycles}

How often owners report, when updates are due, and **who checks an update, in order**. Like every
rule, a change is proposed here and approved by the MD/CEO; it applies from the next cycle
the Strategy Office opens.

- **Owners report** every two weeks, every month or every quarter. It sets the dates SIMS
  suggests when the Strategy Office opens the next cycle (chapter 6). No length is imposed:
  the Strategy Office changes the dates when it opens a cycle, and cycles may overlap.
- **Windows:** the working days for owners to submit, for the Strategy Office to review and
  for sponsors to confirm, the day the report is issued, and when owners are reminded.
  Stages may share days, but a stage cannot start before the one before it.

![Who checks an update](images/admin-review-line.jpg)

1. **Line managers check first** (off unless switched on): each owner's manager, as set
   in **Users & roles**, checks the update before the Strategy Office. They mark it
   checked or send it back. Owners without a manager go straight to the Strategy Office.
2. **The Strategy Office verifies:** always. It is the independent check of the figures.
3. **Sponsors confirm** (on unless switched off): switched off, the Strategy Office's
   verification approves the update.

## Decision rights {#decision-rights}

![Decision rights](images/admin-rights.jpg)

Who approves a **change request** (chapter 5), by size:

- **Budget changes:** how big a rise the executive sponsor and the MD/CEO may each approve,
  as a share of the baseline budget and, if wanted, as an amount. Anything larger goes to
  the Board.
- **Date changes:** how many days later the end date may move for the sponsor and for the
  MD/CEO.
- **Scope changes:** who approves a change to what the initiative will deliver.
- **Project resource requests:** how large a request a project's approver may decide, as
  a share of the project's budget and, if wanted, as an amount. Anything larger goes to the
  MD/CEO. Each project names its approver (chapter 10).

![Project resource requests](images/admin-project-rights.jpg)

1. **Approver: up to (% of the project's budget):** the largest request the project's
   approver decides, as a share of the project's total budget (sample limit: 10%).
2. **Approver: and up to:** an amount limit as well, if wanted. Empty means no limit. A
   request above either limit goes to the MD/CEO.

## Board oversight {#board-oversight-rules}

![Board oversight](images/admin-oversight.jpg)

How the Board oversees the strategy (chapter 3, "Board questions"). Like every rule, a
change is proposed here and approved by the MD/CEO.

- **Review rhythm:** how often the Board reviews the strategy: every month, every quarter
  (the default) or every six months. Management reviews every reporting cycle. The
  **matters arising** in a Board pack cover the whole of this period: the questions still
  open, and those closed since it began.
- **Answering the Board:** how many days management has to answer a question (14 by
  default) and an intervention (7). A question still waiting after that is marked
  **Overdue**, and the MD/CEO and the Strategy Office are told.
- **Who may intervene:** the Board always may. Tick or untick whether **group executives**
  looking in from the parent company may too.

## Users & roles {#users-and-roles}

![Users and roles](images/admin-users.jpg)

- **Invite someone:** type their name and email and choose their roles. They get an
  invitation email (chapter 2).
- **Active, Invited, Deactivated:** everyone, by state. **Search** by name, email or job
  title.
- **Each person:** their department, who they report to, their **roles**, and what they
  are **accountable for** ("owns 3 live initiatives").
- **Edit** changes roles or details, **Reset password** sends a reset link, and
  **Deactivate** ends their access (their history is kept). Role changes apply within 15
  minutes.

## Group of companies {#group-of-companies}

![Group of companies](images/admin-group.jpg)

A **holding company** can run SIMS for itself and its **subsidiaries**. Each subsidiary
runs its own strategy and work in SIMS and never sees the others. Chosen people in the
holding company can **look into** every subsidiary, but not change anything there. Only
system administrators see this section.

1. **Add a company:** give the subsidiary's name, sector, country, currency and time zone,
   and the name and work email of its **first administrator**. SIMS emails them an
   invitation; they sign in and finish setting the company up, as a new company would.
2. **Subsidiaries:** each company in the group, marked **Being set up** until its
   administrator finishes, then **Active**.
3. **Group oversight:** the people here who can look into every subsidiary, with their
   **group role**. Change the role in the list, or press **Remove** to take it away.
4. **Give group role:** choose a person and a role, then press **Give group role**.

The two group roles:

| Group role | Sees every subsidiary as | Sensitive initiatives |
|---|---|---|
| **Group executive** | Its MD/CEO does | Seen in full |
| **Group board** | Its Board does | Only in the totals |

Someone with a group role opens a subsidiary from the **account menu** under **Switch
workspace**, where it is marked **Group view**. A blue notice at the top of every page
says they are viewing it from the group, with a button **Back to** their own company. They can
**comment on monthly updates** there, and **ask questions, comment and raise
interventions** on the plan, objectives and initiatives (chapter 3, "Board
questions"); if they try to change anything else, SIMS says they can look and comment but
not change anything there.

A subsidiary's Strategy Office may **link its objectives to the group's** on its strategy
map, and the holding company then sees how each of its objectives is doing in every
company that links to it (chapter 4, "Group objectives").

A subsidiary appears in the switcher only once its set-up is finished. When someone leaves
the holding company, their group role ends and so does their view of every subsidiary.

In a **subsidiary**, this section shows the holding company's name and **who from the group
can see this company**, with their group role. Group viewers are not listed in the
subsidiary's Users & roles, are never offered as owners or approvers, and get no reminder
emails from it.

## Licence {#licence}

![The licence](images/admin-licence.jpg)

One **licence** covers every company on your SIMS and everyone with access to any of them.
Your SIMS supplier sends it as a file ending in **.sims-licence**. Only system
administrators see this section.

1. **Where SIMS stands:** Trial, Active, Ending soon, Ended (grace period) or Read-only,
   with the dates in plain words below it.
2. **What the licence allows against what is used:** people with access (an invitation not
   yet accepted holds a place), companies, the end date and the licence number.
3. **Install a licence:** choose the licence file, or paste its text, then press
   **Install licence**. It takes effect at once and replaces the licence in use.

The same sentence appears as a **notice at the top of every page**: for system
administrators during the trial and in the 30 days before the licence ends, and for
**everyone** once it has ended.

What happens when:

| When | What you see | Can people make changes? |
|---|---|---|
| No licence yet | A 30-day **trial** | Yes |
| The licence ends within 30 days | **Ending soon**, for system administrators | Yes |
| Up to 14 days after it ended | **Ended**, for everyone, with the day it becomes read-only | Yes |
| After that, or after the trial | **Read-only**: everything can be seen, nothing changed | No, until a new licence is installed |

Signing in, changing your password and installing a licence always work. If you are asked
for a **larger licence** when you invite someone, every place is taken: deactivate someone
who no longer needs access, withdraw an invitation, or ask your SIMS supplier.

> **Tip:** if your IT team set the licence up on the server, this section shows it but
> cannot replace it. They change it there.

## Reminder emails {#reminder-emails}

![Reminder emails](images/admin-reminders.jpg)

Switch reminders on or off for everyone, and choose the day and hour of the **weekly
email**, how many days ahead the **due soon** email warns, and after how many days late
work is reported to those running it and to the Strategy Office. **Send now** sends the
weekly email straight away, for example to test it.
