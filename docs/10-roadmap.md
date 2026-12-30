# 10. Roadmap and status

## 10.1 Build approach

Backend first (database, then APIs per domain), then the web app page by page following
the wireframes. Work is delivered in small slices; each slice is reviewed and committed
with its tests and documentation.

## 10.2 Status

| # | Slice | Status |
|---|---|---|
| 1 | Monorepo, Docker infrastructure, data model and first migration | Done |
| 2 | Row-level security, tenant-scoped database client, health check | Done |
| 3 | Configurable rulesets and escalation ladder; tenant cascade delete; demo seed | Done |
| 4a | Authentication: sign-up with organisation, sign-in, refresh rotation, roles, tenant context per request, API conventions | Done |
| — | Documentation set (this document) | Done |
| 4b | Invitations by email; mail module (SMTP) | Done |
| 5 | Strategy API: plans, framework templates and levels, elements, strategy map read model | Done |
| 5b | KPI management: KPIs, interim targets, definition rules | Done |
| 6a | Rules engine: completion, planned progress, health with reasons, overrides (seed now engine-calculated) | Done |
| 6b | Delivery API (read): register, initiative detail, recalculation, overrides | Done |
| 6c | Delivery API (write): propose/edit initiatives, lifecycle, milestones, tasks, dependencies, objective links | Done |
| 7 | Reporting cycle: periods and deadlines, My updates, verification and challenge, sponsor confirmation, lock and snapshots | Done |
| 8a | Governance: risks and issues, decisions, change requests (maker-checker) | Done |
| 8b | Governance: escalations API (ladder with counts, raise, move up/down, resolve, withdraw, automatic moves with history); portfolio dependencies | Done |
| 8c | Rulesets API: impact preview on today's portfolio, proposals with MD/CEO approval through Decisions required, versions, recalculation on approval | Done |
| 9a | KPI actuals (record, verify), trajectory from the rules, performance overview (benefits by quarter, scorecard, delivered-but-low-value) | Done |
| 9b | Benefits entry: a Benefits tab on each initiative (no new menu item); expected profile by quarter, locked once delivery starts, re-forecasts, realised value per period verified by the Strategy Office, feeding Performance & benefits. Benefits review requests later | Done |
| 10 | Read models: Command Centre dashboard, pillar rollups, delivery-vs-value matrix | Done |
| 11 | Scheduled jobs and reminder emails: a timer on the queue, daily escalation sweep, due-soon emails, weekly email per person (Oversight totals for the Strategy Office and MD), one nudge to invitees with work waiting, settings, personal opt-out; sidebar fits without a scroll bar | Done |
| 12a | Documents API: storage (local disk or any S3), evidence upload/download/remove with type and content checks, evidence per period, reviewed on verification | Done |
| 12b | Report pack API: templates and sections, snapshots (frozen at lock), audience rules, preview content, pack requests and versions, issued packs | Done |
| 12c | Pack rendering as background jobs: PDF (headless Chrome), PowerPoint, Excel appendix; job queue (BullMQ on Redis); downloads and regeneration | Done |
| 13a | Shared API contracts package (`@sims/contracts`): every request and response as zod schemas and types | Done |
| 13b | OpenAPI reference generated from the contracts; route and response drift tests | Done |
| 14 | Web app foundation: design system, app shell, sign-in, typed API client | Done |
| 15 | Command Centre dashboard screen | Done |
| 16 | Strategy map screen; dashboard sidebar cycle widget and legend | Done |
| 17 | Initiative register screen | Done |
| 18a | API: people directory (search members by name, role, department), departments list, register export to Excel (same filters and visibility as the register) | Done |
| 18b | Web app: department filter, **Propose initiative** (guided form: details → objectives and weights → people → baseline and budget, with a reusable people picker), **Export to Excel** | Done |
| 19a | Initiative detail: full read view (overview, why this status, milestones, chart, risks, dependencies, activity, change requests), lifecycle moves and health override; `can` in the API | Done |
| 19b | Initiative detail: editing — details, objectives, milestones, tasks (with field-level permissions in `can`) | Done |
| 19c | Initiative detail: dependencies (with an initiative picker), **Request change** for active baselines, withdraw a pending request | Done |
| 20a | Monthly progress update (owner): My updates, milestone claims, commentary, risks, live checklist, save and submit | Done |
| 20b | Update review: Strategy Office queue, verify, challenge, sponsor approval, comments | Done |
| 21 | KPIs & benefits screen (wireframe page 6): headline figures, expected vs realised chart, delivered-but-low-value, scorecard with trends, **Record KPI actuals** | Done |
| 22 | Escalation centre screen (wireframe page 7): ladder, risk heatmap, open escalations, blocked dependencies, decision log; raise, log risk, move and resolve | Done |
| 20c | Evidence on the update form (upload, list, remove) and in the review panel (download); evidence becomes a blocking checklist item | Done |
| 23 | Board pack builder screen (wireframe page 9): templates, snapshot and audience, sections, live preview, narrative, formats, issued packs with downloads | Done |
| 24 | Administration screen, rules (wireframe page 10): RAG & health rules with impact preview, escalation rules, reporting cycles, rule versions, proposals | Done |
| 25a | Administration API: members (roles, details, deactivate/reactivate with last-admin protection), departments (create, rename, nest, delete empty), organisation settings, audit log | Done |
| 25b | Administration screens: users and roles (with invitations), departments, organisation, audit log; sections shown by role | Done |
| 26a | Workspace set-up API (wireframe page 11): progress and resume, one save per step, framework and terminology, starting rules applied directly, finish; custom field definitions | Done |
| 26b | Sign-up and invitation acceptance screens | Done |
| 26c | Workspace set-up wizard screen (wireframe page 11), including the first pillars and objectives; new workspaces open it until set-up is finished | Done |
| 27 | Forgot password: emailed one-time reset link, new password, signed out everywhere, confirmation email (API and screens) | Done |
| 28 | Email: welcome and "confirm your email" at sign-up, reminder and resend; real delivery through any SMTP provider (Brevo guide), `mail:test` check | Done |
| 29 | Set-up wizard: every level with its own items and "+ Add another" (pillars, objectives, KPIs, initiatives, milestones, tasks), definitions first; delete draft initiatives; Mailpit gets its own port variable | Done |
| 30 | Hosting on Render: one production Docker image (API and web app on one address, Chromium for PDFs), Render blueprint (database, Redis, app), database prepared and migrated on start, sign-in lookups work without a superuser, deployment guide | Done |
| 31 | Clearer strategy step: what each level is for, click-to-use examples per framework, KPIs and delivery folded as optional; **Add pillar** on the strategy map; D'egisTech credit at the foot of every page | Done |
| 32 | Strategy map editing: add, edit and delete pillars and objectives in place, draft initiatives listed and deletable, a pillar shows all its objectives and initiatives, vision card restacked | Done |
| 33 | Strategy set-up reopens after go-live: **Strategy set-up** link in Administration, steps 2 and 3 only, framework template locked | Done |
| 34 | Set-up goes top-down in seven steps: vision first, pillars in their own boxes, objectives under each pillar, initiatives under each objective, team, then tasks with an owner and due date; governance defaults apply | Done |
| 35 | Set-up stops at the pillars (organisation, vision, pillars, heads of unit); new **Plan** page where any head of unit adds objectives under any pillar, initiatives and tasks | Done |
| 36 | No approval step for initiatives added in the app: a "to be reviewed" marker until the Strategy Office reviews them, while the owner works on them | Done |
| 37 | Give tasks and initiatives to invited people before they join: pickers list them, a work-request email, joining hands the work over; **My work** page | Done |
| 38 | Bulk set-up from a spreadsheet: template, upload, preview with row errors, confirm | Done |
| 39 | Oversight view for the Strategy Office, MD and Board: what is missing, overdue or off track | Done |
| 9b | Benefits entry in the initiative page | Done |
| 40 | Design refresh, part 1: navy and gold palette, SIMS mark and favicon, illustrated sign-in page, sidebar with gold current-page marker, softer cards. Further screens to follow | Done |
| 41 | Design refresh, part 2: Command Centre with a navy header, greeting and portfolio health bar, tiles with status icons, gold current cycle stage | Done |
| 42 | Design refresh, part 3: initiative register (health chips with dots, code chips, table headings) and initiative page (code chip, people with initials, fact labels); gold underline on every tab bar | Done |
| 43 | Design refresh, part 4: Performance & benefits (navy header with value captured against what was expected by now, icon tiles), strategy map (gold pillar accents, aspiration banner), Plan (buttons, gold vision); shared HeroBanner and StatTileBody | Done |
| 44 | Design refresh, part 5: Oversight (navy header, icon tiles), gold context line on every page header, gold marker in the Administration menu, navy checkboxes, escalations table no longer cut off | Done |
| 45 | Projects outside the strategic plan: the Strategy Office creates a project and gives it an owner; a workstream per department with its lead; tasks and key milestones; health and progress; project work in My work and for invitees; bulk upload from one sheet | Done |
| 45b | Who can create projects: a tick per role in Administration → Projects (Strategy Office and administrators always), creators own and see what they start, created-by on each project | Done |
| 46 | Projects: budget lines with spend, resource requests approved by the Strategy Office and marked secured, committed and remaining against budget, over-budget warning; bulk upload from one sheet | Done |
| 47 | Meetings anyone in SIMS calls, for anything (a project or a committee), seen only by their chair, scheduler, attendees and action holders; attendance, typed or uploaded minutes, action items in My work (invitees emailed), optional project link; Meetings page in the sidebar; the Strategy Office's register of every meeting with a confidential tick; designations given on joining and shown beside names on action items and tasks; bulk upload from one sheet | Done |
| 48a | Reminder emails for project tasks, meeting action items and meetings tomorrow | Done |
| 48b | Projects and meetings in Oversight, with a department view | Done |
| 48c | Overdue project tasks and action items passed to those running them, then the Strategy Office; any task's due date moved, with the first date and moves kept | Done |
| 48d | Error messages that name the field and say what to fix, everywhere | Done |
| 49a | A latest response, written by the holder, on plan tasks, project tasks, action items and initiatives | Done |
| 49b | Alerts, in the app and by email, to everyone on a task, project task, action item or initiative when someone else changes it; each person chooses emails at once, daily or never | Done |
| 50a | Change password while signed in (other devices signed out, this one kept); administrators email a member a 24-hour reset link from Users & roles | Done |
| 50b | Sign in with Microsoft work accounts (Microsoft Entra ID, OpenID Connect) | Later, when the organisation is ready |
| 51a | Market indicators: the economy, the sector and competitors, with values by date, trend, needs updating, a starter set for Nigeria, and upload from a sheet | Done |
| 51b | Assumptions on initiatives against market indicators; a broken assumption alerts the owner and sponsor and asks for a decision | Done |
| 51c | Realised benefits after inflation, in the plan's starting prices; KPIs compared with the sector and competitors | Done |
| 51d | Market indicators fetched automatically from official feeds (Central Bank of Nigeria, World Bank), each day and on request; exact source links on the starter set | Done |
| 51e | Early warning of slipping work, before health turns red: on the initiative, in Oversight and as an alert to the owner and sponsor | Done |
| 51f | Quarterly realignment review: every initiative in delivery with its signals, a priority and continue, speed up, pause or stop; closing carries the decisions out and tells owners and sponsors | Done |
| 52 | Fewer sidebar entries: the dashboard, Oversight and the quarterly review become tabs of one Command Centre; my updates and update reviews become tabs of Monthly updates; Alerts opens from the bell only. Every page keeps its address | Done |
| 51g | Decision rights: change requests go to the sponsor, the MD/CEO or the Board by the size of the change (budget rise as a share and an amount, days the end date moves, scope), set in the versioned rules and shown before sending | Done |
| 53 | Light and dark mode: each person chooses light, dark or match device, kept in their browser; one click to switch | Done |
| 54 | User Guide for all staff: every page and card explained in plain words, led by annotated screenshots with numbered markers, diagrams, how-do-I recipes and a glossary; PDF and HTML built from Markdown, pictures retaken by script | Done |
| 54b | In-app help: a ? beside the bell opens the User Guide at the part about the current page; the guide ships with every deploy at /guide/ | Done |
| 54c | Tidy page layout: buttons on the title's row on every page, a clear "Back to …" button on every page reached from another, one look for view switches, card actions grouped | Done |
| 55 | Licensing: one signed licence per install (people, companies, end date), checked offline; 30-day trial, notice before the end, 14 days' grace, then read-only; Administration → Licence; the vendor's keygen and issue tools | Done |
| 56a | Group of companies: a parent creates its subsidiaries; chosen people get a group role (group executive or group board) and see every subsidiary, view only, from the company switcher; sister companies never see each other | Done |
| 56b | Board oversight: the Board, group roles and management comment, ask questions and raise interventions on the strategy (the plan, its elements and initiatives); management answers, the asker closes; a Board questions page. Management alone changes the work; projects stay outside board oversight | Done |
| 56b2 | Board oversight on KPIs and initiative tasks; open board questions in the quarterly Board pack ("matters arising"). Escalating unanswered questions moves to 56e | Done |
| 56e | Board oversight rules in set-up: how often the Board reviews (matters arising cover the whole board period), whether group executives may intervene, and how long management has to answer before a question is overdue and goes to the MD/CEO | Done |
| 56e2 | The reporting line in set-up: the owner's line manager may check a monthly update first, the Strategy Office always verifies, the sponsor's confirmation may be switched off | Done |
| 56f | Cycles every two weeks: the cadence offers every two weeks; the Strategy Office opens, moves on and locks each cycle from Update reviews, the next one's dates suggested from the cadence | Done |
| 56g | The Strategy Office decides how long things run: no cycle length limit, overlapping cycles, lock at any stage (unfinished updates marked in reports), plan dates on the Plan page, active initiative and milestone dates moved with a reason, task start dates | Done |
| 56c | Group objectives: a subsidiary may link its objectives to the group's (optional), and the group sees how each is doing across companies | Done |
| 56d | Group oversight: a Group of companies page comparing every company's health, progress, risks and budget, opening any of them | Done |
| 56d2 | Group Board packs: the holding company's Board pack shows each company's own locked figures and the group objectives across the companies | Done |
| 51h | Quarterly review decisions in the Board pack: each review closed in the board period, its counts and summary, and the decisions that changed something, sensitive ones counted but not named for the Board | Done |
| 51i | Decision rights for project resource requests: each project names an approver, picked by department, who decides requests within the rules' limit; the MD/CEO decides above it, and nobody decides their own | Done |
| 11 | Scheduled jobs and reminder emails | Done |
| 57 | Continuous integration: lint, typecheck, unit, web app and end-to-end tests, schema drift, build and documentation on every push and pull request (GitHub Actions) | Done |
| 58 | Browser tests: Playwright drives the built web app in Chrome (signing in and out, what each role sees, a resource request approved by the project's approver), locally and in CI | Done |
| 59 | An initiative's Conversation: its monthly updates with their review, and the comments, questions and interventions of the MD/CEO, the Board and management, in one stream on a card; replaces the Questions tab | Done |
| 60 | Dependency upkeep: patched `unzipper` for exceljs and `minimatch` for the Nest CLI; CI fails on an unaccepted high or critical advisory in production dependencies; Dependabot pull requests for security fixes and weekly updates | Done |
| 59b | The same Conversation on objectives, KPIs and tasks | Next |

## 10.3 Known follow-ups

- The organisation's terminology (what KPIs, initiatives, milestones and tasks are called) is
  saved and editable, but screens still use the standard words. Strategy level names are
  already used on the strategy map.
- Custom field definitions are saved; entering their values on initiative (and other)
  forms comes with those forms.
- Rate-limit counters move to Redis (shared across instances) with the jobs module.
- Email sending moves to a retrying background job (today: sent after commit; failures are reported and resendable).
- Production email provider and sender domain (SPF, DKIM, DMARC).
- A clean-up job purges the stored bytes of removed documents (slice 11).
- Public holidays in the reporting calendar (today: Mon–Fri working days).
- Per-account (not only per-IP) sign-in throttling.
- Billing for the hosted service: taking payment and plans per organisation (the licence,
  slice 55, covers self-hosted installs and the service as a whole).
- Single sign-on with Microsoft work accounts (slice 50b). Password reset (slice 27),
  email verification and changing a password while signed in (slice 50a) are done.
- Production object storage provider and bucket (any S3-compatible service; chapter 21.5).
- Web app: the shared vendor bundle is 189 kB gzipped; screens already load on demand.
- More browser tests as screens change: a monthly update from draft to approval, building a Board pack.
- Prisma's query engine runs some relation loads concurrently inside its own per-query
  transaction, which `pg` reports as deprecated (removed in pg 9). Confirmed in
  `@prisma/adapter-pg` 7.10.1 (it shows when seeding and starting the API); none of our
  code does it. Recheck on the next Prisma upgrade, and stay on pg 8 until it is gone.
- Upgrade to Prisma 8: clears the last accepted advisories (chapter 8.8), then remove them
  from `scripts/security/accepted-advisories.json`.
