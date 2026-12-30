# Changelog

All notable changes, newest first. Dates are when the slice was completed.

## 2026-12-30 — Dependency upkeep (slice 60)

- Patched `unzipper` 0.12.5 for exceljs (a Zip Slip advisory) and `minimatch` 11.0.31
  for the Nest CLI, through `overrides`; advisories down from 8 to 4, all in Prisma's own
  tooling until Prisma 8.
- **CI security gate** (ADR-083, chapter 8.8): `npm run audit:gate` fails on a high or
  critical advisory in a production dependency unless it is accepted, with its reason and
  a review date, in `scripts/security/accepted-advisories.json`.
- **Dependabot**: pull requests for security fixes, and a weekly one for minor and patch
  updates; major versions stay planned slices.

## 2026-12-29 — An initiative's conversation (slice 59)

- **Conversation tab** on every initiative (ADR-082, chapter 33.8), in place of Questions:
  its monthly updates as they come in, with the review steps each passed (checked,
  verified, confirmed) and the challenges and comments on it, and the comments, questions
  and interventions from the MD/CEO, the Board and management, in one stream, oldest
  first. The box to add to it is at the bottom. Old Questions links open it.
- `GET /api/v1/initiatives/{id}/conversation`. Nothing new is stored or shared; the
  Board still does not see sensitive initiatives.
- Reserved matters are no longer planned: the Board comments and asks, management
  decides.
- A browser test: the Board chair reads an initiative's conversation and comments.

## 2026-12-29 — Security updates to dependencies

- `npm audit fix` (no major versions): Express 5.3 with body-parser 2.4 (a compressed
  request body could tie up the API), multer 2.5 (uploads), Nest's Express platform 12.8,
  nodemailer, ws, Vite 8.4 and developer tools. Advisories down from 19 to 6.
- The 6 left wait for a planned change (chapter 8.8): exceljs's `unzipper`, and
  Prisma's own tooling, which only Prisma 8 updates.
- Web app tests wait up to 10 seconds for a screen (was 5), so a full parallel run on a
  busy machine no longer fails.

## 2026-12-29 — Browser tests (slice 58)

- **Playwright** (ADR-081, chapter 8.6). `npm run test:browser` builds everything and
  drives the web app in Chrome against the test database loaded with the demo: a wrong
  password is refused, signing in survives a reload, signing out ends the session, a
  page asked for opens after signing in; the Strategy Office has Administration and the
  Board does not; a project's approver approves a resource request on the page.
- Runs on ports 3200 and 4200, in the installed Chrome (nothing downloaded), and in CI
  after the end-to-end suite; a failure keeps the report and traces.

## 2026-12-29 — Continuous integration (slice 57)

- **CI on GitHub Actions** (ADR-080, chapter 8.10). Every push to `main` and every pull
  request runs three jobs: lint, typecheck, unit and web app tests and the build; the
  end-to-end suite against Postgres 16 with Mailpit, then a check that the migrations
  match `schema.prisma`; and the documentation and User Guide, kept as a download.
- **Schema drift fixed:** `schema.prisma` now declares the index on
  `Organisation.parentId` that the groups migration already creates.
- The contract enums are checked against the Prisma schema on every run.

## 2026-12-29 — Project approvers (slice 51i)

- **Who approves a resource request** (ADR-079). Each project may name an **approver**, a
  manager picked by department (for example the ED, Finance), when it is created or in its
  settings. Only the Strategy Office names them.
- **Administration → Decision rights** gains **Project resource requests**: the approver
  decides a request up to a share of the project's budget (10% by default) and, if wanted,
  an amount; the MD/CEO decides anything larger. Changed and approved like any rule.
- Nobody decides their own request: when the approver asks, or the project has none, the
  MD/CEO decides. Each request says who it goes to and why, and moves, with an alert, when
  its cost, the budget or the approver changes, or the approver leaves.
- Whoever decides is alerted; whoever asked and the project's owner hear the decision. The
  Strategy Office still sees every request; those sent before this stay with it.
- **User Guide:** budget and resources, decision rights and how-do-I steps.

## 2026-12-29 — Quarterly review decisions in the Board pack (slice 51h)

- **Quarterly review decisions** (ADR-078). The Quarterly Board pack gains a section, on
  by default and optional in the Monthly management report: each quarterly review closed
  in the board period, with how many initiatives continue, speed up, pause or stop and its
  summary, then each decision that changed something with the priority before and after
  and the reason. In PDF, PowerPoint and Excel.
- Locking a month or quarter keeps the reviews closed since the previous board period was
  locked, so a review closed just after the quarter ends still goes in that quarter's pack.
- For the Board, decisions on sensitive initiatives are counted but not named.
- **User Guide:** the section in Reports and in the quarterly review; how-do-I steps.

## 2026-12-29 — Group Board packs (slice 56d2)

- **Group of companies in the Board pack** (ADR-077). In a holding company, the Quarterly
  Board pack gains a Group of companies section, on by default; the Monthly management
  report may add it. Each company's initiatives by health and its progress against plan,
  then each company's objectives linked to the group's with their health and scores. In
  PDF, PowerPoint and Excel.
- **Approved figures only.** When the holding company locks a cycle, it keeps what each
  subsidiary's own latest locked cycle reported; a company that has not locked one shows
  as not yet reported. No subsidiary initiative is named and nothing is added up across
  companies.
- **User Guide:** the section in Reports, with a new picture; how-do-I steps.

## 2026-12-29 — Group of companies page (slice 56d)

- **Group of companies** (ADR-076). In a holding company, a new page in the menu shows every
  company side by side: how many initiatives each is delivering and their health, progress
  against plan, open risks and issues, budget and spend in its own currency, and the last
  cycle it locked. **Open** goes into a subsidiary.
- Shown to people with a group role and to the Strategy Office and MD/CEO. Only totals cross
  between companies, through one narrow database function.
- **User Guide:** the Group of companies page, how-do-I steps and glossary.

## 2026-12-29 — Group objectives (slice 56c)

- **Link to the group** (ADR-075). In a subsidiary, an objective's panel on the strategy map
  says which group objective it contributes to. The Strategy Office presses **Link to the
  group…** and picks one of the holding company's objectives, or leaves it unlinked: it is
  optional.
- **Across the group.** In the holding company, an objective's panel lists each company's
  objectives linked to it, with their execution, impact and health. Shown to people with a
  group role and to the Strategy Office and MD/CEO.
- Companies stay walled apart: two narrow database functions carry only these facts across.
- **User Guide:** group objectives in the strategy map and group chapters, how-do-I steps.

## 2026-12-29 — The Strategy Office decides how long things run (slice 56g)

- **Cycles are never held up** (ADR-074):
  - no length limit, every two weeks included, and stages may share days, as long as they
    stay in order;
  - **Open the next cycle** is always offered, so cycles may overlap; Update reviews and My
    updates gain a **Cycle** switcher when more than one is open;
  - **Lock the period…** is offered at any stage, and can **lock even though updates are not
    finished**: they stay as they are and the reports mark them "update not finished".
- **Plan dates.** The Plan page shows the plan's dates, and the Strategy Office changes them
  with **Plan dates**, to any length.
- **Initiative and milestone dates.** On an active initiative the Strategy Office moves the
  start and end, and its milestones' dates, directly, saying why; the reason is kept in the
  history. The budget and weights still go through a change request, as do owners' and
  sponsors' date changes.
- **Task start dates.** A task may say when it starts as well as when it is due (Plan →
  Tasks and the initiative's Tasks).
- **User Guide:** running the cycle, plan and initiative dates, task dates, how-do-I steps.

## 2026-12-29 — Cycles every two weeks, running the cycle (slice 56f)

- **Every two weeks.** Administration → Reporting cycles → **Owners report** offers every
  two weeks, every month or every quarter (ADR-073). Every two weeks, a cycle must finish
  within ten working days. My updates is titled by the cycle's rhythm.
- **Running the cycle in the app.** Until now a cycle could only be opened, moved on and
  locked through the API. The Strategy Office now does it from **Update reviews**:
  - a button on the title row moves the cycle to Strategy Office review, then sponsor
    review, then **Lock the period…**, which names any update that stops the lock and can
    approve those still with the sponsor;
  - between cycles, **Open the next cycle** suggests the name and dates from the rhythm:
    the period after the last one, opening as far into it as the last did.
- **User Guide:** running the cycle, choosing how often owners report, how-do-I steps.

## 2026-12-28 — The reporting line (slice 56e2)

- **Administration → Reporting cycles → Who checks an update.** The order every monthly
  update passes, part of the versioned rules (ADR-072):
  - **Line managers check first** (off by default): the owner's manager on the people
    list checks the update before the Strategy Office, marking it checked or sending it
    back. Owners without a line manager go straight to the Strategy Office.
  - **The Strategy Office verifies**, always.
  - **Sponsors confirm** (on by default): switched off, verification approves the update.
  - A cycle keeps the line it opened with.
- **Line managers** are alerted when an update waits for them, see how many on My updates,
  and have a **With line manager** tab in Update reviews. The Strategy Office cannot
  verify until the line manager has checked, but may check it for them (recorded).
- Owners see who has their update; a challenge names who sent it back. The cycle tracker
  counts updates with line managers.
- **User Guide:** the reporting line in Administration and Monthly updates, how-do-I steps.

## 2026-12-28 — Board oversight rules (slice 56e)

- **Administration → Board oversight.** A new rules section, proposed and approved like
  any rule change (ADR-071):
  - **The Board reviews** every month, quarter (the default) or six months. A Board pack's
    matters arising now cover the whole board period, so a quarterly pack also lists the
    questions closed in the quarter's first two months.
  - **Answer times:** management answers a question within 14 days and an intervention
    within 7, by default.
  - **Who may intervene:** the Board always; group executives looking in from the parent
    unless switched off.
- **Overdue board questions.** Each question shows when it should be answered by. Past
  that it is marked **Overdue**, and the MD/CEO, the Strategy Office and the people on the
  item are alerted once. Board questions shows how many are overdue and the answer times.
- **User Guide:** the Board oversight section of Administration, answer times on Board
  questions, and how-do-I steps.

## 2026-12-28 — Board oversight on KPIs and tasks, matters arising (slice 56b2)

- **KPIs and tasks.** A Questions button on every KPI row on the strategy map, and on every
  task on an initiative's Milestones tab, opens its questions and comments. The KPI's owner
  and the objective's owner, or whoever holds the task and the initiative's owner, are
  alerted.
- **Matters arising in the Board pack.** Locking a period now freezes the board questions
  and interventions still open or answered, and those closed during the period. The
  quarterly Board pack has a new section, on by default, listing them with their answers,
  open interventions first; the monthly management report offers it too. Sensitive
  initiatives stay out of the Board's copy. PDF, PowerPoint and Excel all carry it.
- **Plan page.** The description now says the pillars are set by the Strategy Office and
  shape the strategy map everyone works to.
- **User Guide:** asking about a KPI or a task, and matters arising in the Board pack.

## 2026-12-28 — Board oversight (slice 56b)

Management alone sets and changes each company's strategy and work; boards oversee it
(ADR-070).

- **Questions and comments on the strategy.** On the plan (Plan → Questions), any pillar
  or objective (strategy map, under the panel) and any initiative (its Questions tab),
  anyone who can see it may leave a **comment** or ask a
  **question**. Management answers; whoever asked closes it once satisfied. Threads change
  nothing on the item.
- **Interventions.** The Board, and a group executive looking in from the group, may raise
  an **intervention**: a concern that needs action. The MD/CEO hears of it as well as the
  people on the item.
- **Board questions.** A new Command Centre tab lists every question and intervention you
  can see, by status (waiting for an answer, answered, closed), with open interventions
  flagged.
- **Alerts.** The owner and sponsor (the Strategy Office for the plan) are alerted to new
  threads and replies, and the asker to replies.
- **Group view.** Taking part in threads works in a group view too, marked "from the group".
- **The strategic part only.** Projects and meetings have no threads, and the Board still
  does not see them.
- **User Guide:** a Board questions section and how-do-I steps.

## 2026-12-25 — Group of companies (slice 56a)

- **Subsidiaries.** A company's system administrator can add companies to its group
  (Administration → Group of companies → Add a company). Each starts in set-up with its own
  rules, and its first administrator is invited by email to finish it, as a new company
  would. The group is one level deep, and sister companies never see each other.
- **Group roles.** The parent's administrator gives chosen people a group role: *group
  executive* (sees every subsidiary as its MD/CEO does, sensitive initiatives included) or
  *group board* (as its Board does, sensitive initiatives only in totals). They open any
  subsidiary that has finished set-up from the company switcher, marked *Group view*.
- **Look and comment.** In a group view everything can be seen and monthly updates can be
  commented on, but nothing else changed (`403 GROUP_VIEW_ONLY`), with a notice on every
  page and a button back to their own company.
- **The MD/CEO and the Board comment on updates.** In every company they can now open any
  monthly update of an initiative they can see (the Board has **To review** too) and join
  its conversation, without verifying, challenging or approving it.
  Group viewers are not offered as owners, get no reminders there, are not counted twice
  by the licence, and are listed in the subsidiary's own Group of companies section.
- **User Guide:** a Group of companies section with a picture, and how-do-I steps.

## 2026-12-25 — Licensing (slice 55)

- **One licence per install.** A signed licence file says who SIMS is licensed to, how many
  people and companies it covers, and until when (or with no end date). It is checked
  offline, so an install on a customer's own servers needs no internet to be licensed, and
  changing a word of it breaks it. A complimentary kind is for licences given free.
- **Administration → Licence** (system administrators): what the licence allows against
  what is used across every company on the install, and installing a new one by choosing
  the `.sims-licence` file or pasting its text. A licence can also come from the server's
  settings (`SIMS_LICENCE` or `SIMS_LICENCE_FILE`).
- **Trial, notice, grace, read-only.** Without a licence an install runs a 30-day trial.
  Administrators are told 30 days before a licence ends; after the last day everyone is
  told and everything keeps working for 14 days; then SIMS is read-only (everything can be
  seen, nothing changed, reminder emails pause) until a new licence is installed. Signing
  in, passwords and installing a licence always work.
- **Limits.** Inviting, accepting, restoring someone's access and signing up a new company
  stop at the licence's limits, with a message saying what to do. Someone in several
  companies counts once; an invitation holds a place until it is accepted or withdrawn.
- **For the vendor:** `npm run licence:keygen` makes the signing key once (kept outside the
  repository, never printed) and `npm run licence:issue` issues a licence. Neither ships in
  the Docker image.
- **User Guide:** a Licence section with a picture, and what the notice at the top means.

## 2026-12-24 — Tidy page layout (slice 54c)

- **Buttons on the title's row.** Every page's buttons now sit level with its title at the
  right, instead of sinking to the description line (Market indicators, Plan, Projects),
  stacking unevenly (Meetings) or piling up beside a picker (Record KPI actuals). On a
  phone they drop below the title and wrap neatly.
- **A clear way back.** Every page reached from another has a **Back to …** button with an
  arrow above its title: Add initiative and an initiative (**Back to initiatives**), a
  project and its uploads, a meeting, an indicator, the uploads and Record KPI actuals.
  It replaces faint text links, a breadcrumb and a link hidden in the context line.
- **One look for view switches:** Watching / Archived on Market indicators and the status
  filter in Users & roles now match Your meetings / All meetings and Oversight.
- **Card actions together:** the quarterly review's Continue the rest sits beside Discard
  and Close the review; a meeting's Save minutes and Upload minutes file share one row;
  Add task on each workstream is outlined so it no longer competes with the page's main
  buttons. On Market indicators, how many need a new value is a yellow note beside
  Add the usual indicators.
- **User Guide:** text, markers and 20 pictures updated.

## 2026-12-24 — Help in the app (slice 54b)

- **A ? beside the bell** (in the phone's top bar, and on the sign-in pages) opens the User
  Guide in a new tab, at the part about the page you are on: the register, an initiative,
  monthly updates, a project, Administration's decision rights, and so on. The account
  menu has **User guide** too.
- **The guide ships with the app** at `/guide/index.html`, built from the same chapters as
  the PDF each time the web app is built, so it is always current after a deploy. It has
  **Print or save as PDF** and **Back to SIMS**, and loads its pictures as you scroll.
- **Links cannot quietly break:** guide headings the app links to carry fixed anchors, a
  test fails if the app names one the guide lacks, and the build fails if one is used
  twice.

## 2026-12-24 — User Guide for all staff (slice 54)

- **A plain-language User Guide** (`npm run guide:build` → `docs/dist/SIMS-User-Guide.pdf`
  and `.html`), separate from this technical documentation. It is written for anyone in
  the organisation, explains what every page and card means, what it is for and how to
  use it, and stays generic: the pictures show the sample organisation.
- **Picture-led.** 57 annotated screenshots with gold, numbered markers, each followed by a
  key that explains every number, plus diagrams: the strategy ladder, roles, health
  colours, the monthly cycle, the initiative life stages, who approves a change, the
  escalation ladder, the delivery against value matrix and the emails SIMS sends.
- **Fourteen chapters:** welcome, getting started, the Command Centre, strategy, initiatives,
  monthly updates, performance and market indicators, risks, reports, projects and
  meetings, my work and alerts, administration, how-do-I recipes and a glossary.
- **Retaken by script.** `npm run guide:sample` adds a sample project and meetings to a
  test copy; `npm run guide:screens` signs in as the right people and retakes every
  picture with its markers against test servers; `docs/user-guide/README.md` explains how.

## 2026-12-24 — Light and dark mode (slice 53)

- **Each person chooses light, dark or match device.** The sun or moon button beside the
  account menu (beside the bell on phones, and on the sign-in pages) switches in one click;
  the account menu's **Appearance** group also offers **Match device**, the default, which
  follows the computer's or phone's own setting.
- **A calm dark mode:** cool blue-grey surfaces rather than black, soft white text, and
  lighter brand and status colours. The navy sidebar and banners stay as they are. Every
  text and background pair meets WCAG AA contrast.
- The choice is kept in the browser, and other open tabs follow. A dark choice never
  flashes white when a page opens.
- No server change. Chapter 18.3, ADR-064.

## 2026-12-23 — Decision rights (slice 51g)

- **Who approves a change request now depends on its size.** A request goes to the
  executive sponsor, the MD/CEO or the Board: budget rises by their share of the baseline
  and their amount, date changes by how many days later the end date moves, and scope to
  whichever level is chosen. The defaults are: the sponsor up to 10% or 30 days, the MD/CEO
  up to 25% or 90 days, and the Board above that.
- **Set in Administration → Decision rights**, as part of the rules: proposed, previewed and
  approved by the MD/CEO like other rule changes. Amount limits are optional.
- **The request dialog shows where it will go and why** before it is sent, e.g. "Goes to
  the MD/CEO: The end date moves 45 days later, more than the sponsor's 30 days". The
  reason stays on the change history and in the audit trail.
- **Nobody approves their own request:** when the sponsor asks, the MD/CEO decides, and when
  the only MD/CEO asks, the Board does. Sensitive initiatives never go to the Board. Any
  Board member may record the Board's decision.
- No migration. Chapter 7.7, ADR-063. Next: quarterly review decisions in the Board pack
  (slice 51h).

## 2026-12-23 — Fewer sidebar entries (slice 52)

- **Command Centre** in the sidebar now has tabs: **Overview** (the dashboard),
  **Oversight** and **Quarterly review**, which no longer have sidebar entries of their own.
- **Monthly updates** in the sidebar has tabs: **My updates** and **To review** (was
  Reviews). A reviewer with no updates of their own goes straight to To review.
- **Alerts** opens from the bell; it no longer has a sidebar entry.
- Every page keeps its address, so links in emails and alerts still work. Tabs show only
  to people who can open them. 17 sidebar entries become 13 (ADR-062).

## 2026-12-23 — Quarterly realignment review (slice 51f)

- New **Quarterly review** page (after Oversight) for the Strategy Office and MD/CEO;
  administrators and the Board read it. A review covers every initiative running or on
  hold in the current plan, needing attention first: red, broken assumptions or heading
  for red, then other early warnings, then amber. It also lists objectives with nothing
  in delivery.
- Each initiative gets a **priority** (1 to 5) and a decision: **continue, speed up, pause
  or stop**, with a reason unless it continues. **Continue the rest** records continue for
  every initiative not yet decided. Nothing changes until the review closes.
- **Closing** needs every decision. It sets priorities, puts paused work on hold, cancels
  stopped work and resumes work on hold that continues. It keeps the signals as they were
  and alerts everyone on each changed initiative. The initiative page shows the latest
  decision.
- One review is open at a time; an open one can be discarded.
- Migration `…_realignment_reviews`, chapter 30 (ADR-061). Next: decision rights (slice
  51g); the decisions join the Board pack in slice 51h.

## 2026-12-23 — Early warning of slipping work (slice 51e)

- An active initiative that is still **green or amber** but slipping now says so, before
  it turns red. Five signs, most serious first: **heading for red** (the gap behind plan
  is widening and passes the Amber limit within 60 days, with the date), **milestone
  slipping** (overdue, forecast late, or due within three weeks and under half done),
  **stalled** (no verified progress for four weeks while the plan moved on), **finishing
  late** (behind plan and, at the current pace, ending a month or more late) and **dates
  keep moving** (tasks moved twice or more).
- The initiative's **Overview** opens with an **Early warning** box listing them.
- **Oversight** has a new check, **Initiatives slipping**, those heading for red first;
  the weekly email lists them under Off track.
- Each day the owner and sponsor are **alerted** to a new sign, once; a sign that clears
  and returns is told again.
- Migration `…_early_warnings`, chapter 7.4 (ADR-060). Next: the quarterly realignment
  review (slice 51f).

## 2026-12-23 — Market indicators fetched from official sources (slice 51d)

- An indicator can have an **automatic source**: the Central Bank of Nigeria (US dollar
  rate, headline and food inflation, the Monetary Policy Rate, the Bonny Light crude
  price) or the World Bank (annual GDP growth). SIMS reads them **each day** with the
  reminders, and **Fetch latest values** reads them on request, for one
  indicator or all.
- Only new dates are added, with **SIMS** as recorder and the publisher in the note. A
  figure already recorded is never overwritten; differences are counted. A source that
  does not answer is named, with what to do, and nothing changes.
- The starter set now links to the exact page of each figure and comes with its feeds:
  **Crude oil price (Bonny Light)** replaces Brent, **Real GDP growth (annual)** is
  added, and quarterly GDP growth (no readable feed) and the US federal funds rate leave
  it. Existing organisations were updated by the migrations; an indicator with values is
  archived rather than deleted.
- New values are checked against assumptions at once. The Values table shows the newest
  30, with **Show all**.
- Migrations `…_indicator_feeds` and `…_indicator_feeds_cbn_crude`, chapter 29.10 (ADR-059). Slices after renumbered: next is
  early warning of slipping work (slice 51e).

## 2026-12-22 — After inflation, and against the market (slice 51c)

- On a market indicator in %, the Strategy Office can choose **Use for inflation**. One
  indicator is the organisation's inflation measure.
- **Performance & benefits** and each initiative's **Benefits** tab then also show
  realised money **after inflation**, in the prices of the plan's start, with how far
  prices have risen since. Expected benefits were agreed then, so this shows whether the
  value delivered is really keeping up.
- A KPI can be **compared with a sector or competitor indicator** in the same unit, from
  the indicator's page. The KPI scorecard shows **Ahead**, **Behind** or **Level** and the
  gap at the KPI's latest reading.
- Migration `…_real_terms_benchmarks`, chapter 29.9 (ADR-058). Next: early warning of
  slipping work (slice 51d).

## 2026-12-22 — Assumptions on initiatives (slice 51b)

- An initiative's new **Assumptions** tab says what it depends on in the market, against a
  market indicator: "the naira stays at or below 1,600 ₦ per $", with how serious a break
  would be, the benefit at risk and why it matters. The owner, sponsor and Strategy Office
  keep them.
- Every recorded, corrected, removed or uploaded value is checked against them. When one
  **breaks**, the owner and sponsor are alerted and SIMS opens an **escalation** asking the
  right person to decide: go on, change course or pause. When it **holds again**, they are
  told, and the escalation stays open for the decision.
- An assumption already broken when stated is refused, naming the value that breaks it.
- An indicator's page lists the **initiatives that depend on it**.
- Migration `…_assumptions`, chapter 29.8 (ADR-057). Next: benefits and KPIs after
  inflation, and against the sector (slice 51c).

## 2026-12-22 — Market indicators (slice 51a)

- **Market indicators** under Command: what the organisation watches outside, as
  Economy, Sector, Competitors or Other, each with its unit, how often it is published and
  its source.
- Each shows its latest value, the change since the one before and **Needs updating**
  when a new value is due, allowing for publishing delays. An indicator's page has a
  trend chart and every value with who recorded it.
- The Strategy Office records and corrects values, or uploads many from one sheet.
  **Add the usual indicators** adds the naira rate, inflation, food inflation, the policy
  rate, GDP growth, the oil price and the US policy rate, with no values filled in.
- Migration `…_indicators`, new chapter 29 (ADR-056). Next: assumptions on initiatives
  (slice 51b).

## 2026-12-22 — Change password, and administrators sending reset links (slice 50a)

- **Change password** in the account menu: the current password, then the new one twice.
  This device stays signed in, every other device is signed out, and a confirmation email
  is sent.
- **Reset password** on Administration → Users & roles emails a member who cannot sign in
  a link to choose a new password. It works once, for 24 hours, and names who sent it.
  Their password stays the same until they use it.
- Both are in the audit log. No migration (ADR-055).

## 2026-12-22 — Alerts when someone changes your work (slice 49b)

- A **bell** beside the SIMS name, and **Alerts** under My work, show how many changes
  others made to your work that you have not seen. This covers plan tasks, project tasks,
  meeting action items and initiatives you hold or help run.
- The Alerts page lists who did what ("Nkechi Ibe marked it Done"), newest first. Opening
  an alert goes to the item, and **Mark all read** clears them.
- Alerts are emailed as they happen (a burst as one email), once a day with the daily
  reminders, or never. Each person chooses on the Alerts page.
- Whoever made a change is not told; anyone a change takes the work from is.
- Migration `…_alerts`, new chapter 28 (ADR-054).

## 2026-12-22 — A latest response on tasks, action items and initiatives (slice 49a)

- Plan tasks, project tasks, meeting action items and initiatives each have a **Latest
  response** box. Their holder, or whoever runs them, writes where things stand. Each
  response shows who wrote it and when, and replaces the one before.
- A plan task's assignee may respond without being able to edit the task. Responses can
  also be written from My work.
- Earlier responses are kept in the audit log.
- Migration `…_latest_response` (ADR-053).

## 2026-12-22 — Error messages that say what to fix (slice 48d)

- Every error box now names the fields to fix and why, for example "End time: The meeting
  must end after it starts.", or a list under "Please check:" when there are several.
- Validation messages are plain English everywhere ("This is required", "Use at least 2
  characters", "Choose one from the list"), on the server and in forms.
- Scheduling a meeting checks the name, date and times before sending, and marks the
  field to fix with the reason under it.
- ADR-052. No schema change.

## 2026-12-22 — Overdue follow-up and moving due dates (slice 48c)

- Overdue project tasks and meeting action items are passed on by email: after 3 days to
  those running the work (part lead and project owner; chair and scheduler), after 10 days
  to the Strategy Office (not for confidential meetings). Each step once; both adjustable
  or off in Administration → Reminder emails. Oversight shows each item's step.
- Any plan task, project task or action item can be moved to a new due date by whoever may
  edit it, with an optional reason kept in the audit log. The first date and number of
  moves are kept and shown ("moved from 10 Dec 2026, 2 moves"); moving restarts the
  follow-up.
- Migration `…_due_date_moves_and_follow_up` (ADR-051).

## 2026-12-22 — Projects and meetings in Oversight (slice 48b)

- Oversight has a second view, **Projects and meetings**: running projects worst first,
  a view by department (project parts, tasks and milestones, and action items held by its
  people), overdue project work and action items with who holds them, and who to follow up
  with. The Strategy Office and administrators also see meetings coming up, meetings with
  no minutes, and overdue action items of confidential meetings, counted only.
- `GET /api/v1/oversight/delivery` (ADR-050). No schema change.

## 2026-12-22 — Reminders for projects and meetings (slice 48a)

- The daily due-soon email now lists project tasks and meeting action items coming due,
  and reminds the chair and attendees of each meeting the day before, with its time and
  place.
- The weekly email lists overdue and this week's project tasks and action items with the
  plan's, and goes out even before there is a strategic plan.
- People invited who have not joined are nudged about project tasks and action items
  waiting for them too.
- No schema change.

## 2026-12-22 — PMO and MMO names (slice 47a)

- The Projects page is now the **Project Management Office (PMO)** and the Meetings page
  the **Meeting Management Office (MMO)**, in the sidebar, page titles and back links.
  Administration's Projects tab, which sets who can create projects, is now **PMO**.
  Addresses (`/projects`, `/meetings`) and the API are unchanged.

## 2026-12-22 — Meetings (slice 47)
- **Meetings** in the sidebar: every meeting you chair, scheduled or attend, or hold an
  action item from, coming up first.
- **Anyone can schedule a meeting**, about anything: a project review, a year-end party
  committee, a retreat. Give it a name, date and times, a place or video link, a chair
  and an agenda, and pick the **attendees** from people in SIMS.
- **Only the meeting's people work on it**: its chair, whoever scheduled it, its attendees
  and anyone given one of its action items.
- A meeting can be **about a project**, if you like. The project page then lists the
  meetings about it that you are part of. Linking a project does not show the meeting to
  the project's team.
- A **meeting page** shows the agenda, the attendees and the action items. The chair, or
  whoever scheduled it, writes the **minutes** or **uploads the minutes file**, sets the
  meeting to held or cancelled, and ticks **who came**.
- **Action items** can be given to anyone in SIMS, or to someone invited (they are emailed).
  They appear in **My work → Action items from meetings**, where the person sets their
  status.
- **Meetings upload from one sheet**: download the template, fill a row per meeting and per
  action item (with a project code if you like), check the preview, then add everything at
  once.
- **The Strategy Office's register**: an **All meetings** view lists every meeting, who
  chairs and scheduled it, its status, minutes and overdue action items. The Strategy
  Office reads any meeting without changing it, unless it is ticked **Confidential**.
- **Designations**: people give their designation (job title) when they join, and change
  it under **Your designation** in the account menu. It shows beside their name on action
  items, project tasks and attendee lists.

## 2026-12-22 — Project budget and resources (slice 46)
- Each project page has a **Budget & resources** section: budget lines by category with
  what was budgeted and spent, and tiles for budgeted, spent, committed, remaining and
  waiting for approval.
- The owner and workstream leads **request resources** (people, equipment, software,
  funding, space, services) with quantity, cost, needed-by date and the budget line that
  pays for it.
- The **Strategy Office approves or declines** each request, with a note; the requester
  then **marks it secured**.
- Remaining budget counts approved requests as committed; a line or project that goes
  **over budget** is shown in red. Late requests are flagged.
- Project cards show the share of the budget used and requests waiting for approval.
- **Budget upload from one sheet**: download the template, fill a row per budget line or
  resource, check the preview, add everything at once.

## 2026-12-22 — Who can create projects (slice 45b)
- **Administration → Projects**: tick the roles that may create projects. The Strategy
  Office and administrators are always allowed.
- Someone allowed who creates a project owns it unless they name an owner, and always sees
  it. The **Strategy Office sees every project** the moment it is created.
- Each project page shows **Created by**.

## 2026-12-22 — Projects (slice 45)
- New **Projects** page in the sidebar, for work outside the strategic plan such as a new
  business launch. Projects never count in the strategy figures.
- The **Strategy Office** creates a project and gives it to an **owner** (someone invited
  but not joined yet is emailed and gets it on joining).
- The owner adds a **workstream per department** (from Administration → Departments) or
  team, each with a **lead** who manages its tasks.
- **Tasks** have an assignee, start and due dates and notes; **key milestones** are
  flagged. The assignee updates the status, from the project or from **My work**.
- **Health and progress** for each project and workstream: delayed when a key milestone or
  the end date is missed, at risk with any overdue or blocked task.
- **Bulk upload from one sheet**: download the template, fill a row per task, check the
  preview, add everything at once.
- **My work** lists project tasks and the projects you own; the join page says when a
  project is waiting.

## 2026-12-21 — Design refresh, part 5: the remaining pages (slice 44)
- **Oversight** opens with the navy header and icon tiles for Missing, Overdue and Off track.
- Every other page (Risks, Reports, My work, My updates, Reviews, Administration…) shows its
  context line in **gold small capitals** above a larger title.
- **Administration:** the open section has a gold marker, like the sidebar.
- **Checkboxes, radios and sliders** use the brand navy instead of the browser's blue.
- **Fix:** on the escalation centre the open escalations table was cut off on laptop
  screens (the **Open** buttons were hidden); it now has two-thirds of the row.

## 2026-12-21 — Design refresh, part 4: performance, strategy map, Plan (slice 43)
- **Performance & benefits** opens with a navy header: the year's **value captured**
  (verified realised against expected, as a gold bar) with a tick where it should be by
  now; headline tiles with icons; **Record KPI actuals** in gold.
- **Strategy map:** a gold accent on each pillar card and a richer aspiration banner.
- **Plan:** **Bulk set-up** and **Strategy map** as buttons; the vision with a gold accent.
- The navy header and the headline tiles are shared components, so the Command Centre and
  Performance stay alike.

## 2026-12-21 — Design refresh, part 3: initiatives (slice 42)
- **Initiative register:** health filters with coloured dots (navy when chosen), codes as
  chips, small-capital column headings, a soft navy row highlight on hover.
- **Initiative page:** the code as a navy chip beside the title; owner, sponsor and
  benefits owner with their initials; clearer fact labels.
- **Tabs** everywhere (register, initiative, Plan, Reviews) are underlined in gold.

## 2026-12-21 — Design refresh, part 2: Command Centre (slice 41)
- A **navy header** with the plan, snapshot date, a greeting, the **View** picker and a
  **portfolio health** bar: on track, at risk and delayed in one line, each with its count
  and share.
- **Headline tiles** with larger figures, an icon in the status colour and a gentle lift on
  hover; all on one row on wide screens.
- The **current reporting stage** is highlighted in gold.

## 2026-12-21 — Design refresh, part 1 (slice 40)
- **Navy and gold** palette across the app: cool light canvas, white cards with softer depth
  and rounder corners, a deep navy sidebar with a gold marker on the current page and a gold
  "due" badge.
- **SIMS mark:** three gold pillars rising on a navy tile, in the sidebar, the sign-in page
  and the browser tab.
- **Sign-in page:** an illustrated brand panel (pillars, initiatives and a gold line of
  verified value reaching the target) with "Completion is not success." and three promises.

## 2026-12-21 — Benefits on each initiative (slice 9b)
- **Benefits tab** on every initiative page (no new menu item): money totals, a card per
  benefit with expected, forecast and verified realised value, a quarter table and the
  figures per reporting period.
- **Add benefit:** money (organisation currency) or another measure with its unit, how it is
  measured, and the expected amount per quarter.
- **Locked once delivery starts:** owners then **re-forecast** quarters; the Strategy Office
  changes expected amounts or adds benefits.
- **Record realised value** per open reporting period with evidence; the Strategy Office
  **verifies** it. Only verified value counts, here and on **Performance & benefits**, which
  now reflects what people enter instead of demo data only.
- **API:** `GET`/`POST /initiatives/:id/benefits`, `PATCH`/`DELETE /benefits/:id`,
  `PUT /benefits/:id/actuals`, `POST /benefits/:id/actuals/verify`. Migration
  `20261227090000_benefits_entry` (ADR-044).

## 2026-12-21 — Reminder emails on a timer; tidier sidebar (slice 11)
- **Weekly email** to each person with something to act on: their overdue work, what is due
  in the next 7 days, what is off track and gaps to fill, each linking to the page. The
  Strategy Office and MD/CEO also get **Across the plan**: Missing · Overdue · Off track and
  the five people to follow up with.
- **Due soon:** a daily email about tasks and milestones coming due (3 days ahead by
  default); each item is reminded once.
- **Invitees with work waiting** are reminded once after three days, with a new link.
- **Escalations** now move up the ladder every day on the timer, not only when a screen is
  opened.
- **Administration → Reminder emails** (Strategy Office, administrators): on or off, day,
  hour, due-soon days; **Send this week's emails now** / **Send today's reminders now**.
  Nobody gets the same reminder twice.
- **My work → Email me reminders:** anyone can turn their own reminders off.
- **Sidebar:** tighter spacing so every link fits on a laptop screen; on shorter windows it
  scrolls without a visible scroll bar.
- **API:** `GET`/`PATCH /reminders/settings`, `POST /reminders/run`,
  `PUT /me/email-preferences`; `emailReminders` on `GET /me/work`. Migration
  `20261226090000_reminders` (ADR-043). On Render's free plan, reminders wait while the app
  sleeps and go out when it wakes.

## 2026-12-20 — Oversight: missing, overdue, off track (slice 39)
- **New Oversight page** (sidebar, after Dashboard) for the Strategy Office, administrators,
  the MD/CEO and the Board: what needs following up across the plan, for the whole plan or
  one pillar.
- **Missing:** pillars with no objectives, objectives with no owner or no initiatives,
  initiatives with no owner, no end date or nothing planned, tasks with no owner or due date,
  work waiting for someone invited to join, initiatives to be reviewed.
- **Overdue:** tasks, milestones and initiatives past their dates, longest overdue first.
- **Off track:** initiatives delayed or at risk, pillars and objectives red or amber.
- Every row links to the item and says who should act; **Who to follow up with** lists the
  people with the most to act on.
- **API:** `GET /oversight` (`pillarId` optional), roles `OVERSIGHT_ROLES` (ADR-042).

## 2026-12-20 — Bulk set-up from a spreadsheet (slice 38)
- **Plan → Bulk set-up from a spreadsheet** (Strategy Office and administrators): download
  an Excel template (How to fill, Pillars, Objectives, Initiatives, Tasks; current pillars
  filled in), fill it in, upload it.
- **Preview before anything changes:** every row is shown as **Will be added**, **Already
  there** or **Problem**, with the reasons in plain words ("No objective called “…”: check
  the spelling, or add it on the Objectives sheet", "invite them first", "The end date is
  before the start date").
- **All or nothing:** nothing is added while any row is wrong; then everything is added at
  once. Items already in the plan are left as they are, so the same file can be uploaded
  again after adding to it.
- Rows name their parent by name or code and people by email; initiatives and tasks can go
  to people invited, who get **one** email listing all the work given to them.
- Initiatives come in as drafts with codes from their pillar; tasks go under the first
  milestone (a **Delivery** milestone is made when there is none).
- **API:** `GET /plans/current/import/template`, `POST /plans/current/import/preview`,
  `POST /plans/current/import` (`422 IMPORT_HAS_ERRORS`); audit `PLAN_IMPORTED` (ADR-041).

## 2026-12-20 — Work for people invited, not joined yet; My work (slice 37)
- **Give a task or an initiative to someone invited** who has not joined yet: owner and
  assignee pickers list them after members ("Invited, not joined yet"), on the Plan page's
  Tasks tab, the initiative's tasks, **Add initiative** and **Edit details**.
- **Work request email:** "Hassan Danjuma has given you a task in Meridian…: the task, its
  initiative and due date (or the initiative to own), with **Join and accept**. The link is
  renewed for another 7 days.
- **Joining is accepting:** the accept page pre-fills their name and says what is waiting;
  on joining, the work becomes theirs and they land on the new **My work** page.
- **My work** (sidebar): the initiatives you own and your open tasks, with a status picker.
- Re-inviting carries the work to the new invitation; revoking frees it. Invite forms take
  an optional **Name**. Owners-to-be show as "Name · invited, not joined yet".
- **API:** `GET /members/invited`, `GET /me/work`; `assigneeInvitationId` on task writes,
  `ownerInvitationId` on initiative writes; `invitee` / `ownerInvitee` in views; `name` on
  invitations; `name` and `waitingWork` on the invitation lookup. Migration
  `20261224090000_work_for_invitees` (ADR-040).

## 2026-12-20 — Pillars stand alone (fix)
- **Set-up step 3 showed pillars as if under the first one** (codes O1, BGAD1, BGAD2): the
  pillar level had been named after a pillar ("Business Growth and Development") in an
  earlier set-up screen. Migration `20261223090000_standalone_pillar_codes` puts such a
  level back to **Strategic pillar** and renumbers its pillars **P1, P2, P3…**, with
  generated objective codes following their pillar; codes typed by hand are kept.
- **Use different words?** now refuses a pillar's own name or a numbered name, with the
  reason under the field; `PUT /plans/:id/levels` refuses the same (`NAME_IS_AN_ITEM`,
  `NAME_HAS_NUMBER`) (ADR-039).

## 2026-12-20 — No approval step; "To be reviewed" marker (slice 36)
- **Initiatives are no longer approved.** Added one by one in the app, an initiative starts
  as **not started yet** and its owner works on it straight away. **Propose initiative** is
  now **Add initiative**, with one button.
- **To be reviewed / Reviewed marker:** an amber dot badge until the Strategy Office,
  an administrator or the MD/CEO reviews it, then green with who and when on hover. Shown
  on the register, the initiative page, the Plan page and the strategy map. Initiatives a
  reviewer adds are reviewed at once.
- **Mark as reviewed** on the initiative page for reviewers; **Only those to be reviewed**
  toggle on the register (`?review=pending`).
- **Owners and sponsors start delivery** themselves (**Start delivery**); pausing, closing
  and cancelling stay with the Strategy Office. The Pipeline tab reads "not started yet".
- **API:** `POST /initiatives/:id/review`; `review` on register items and the detail,
  `can.review`, register filter `review=pending|done`, `toReview` on the strategy map's
  contributors and pipeline; `POST /initiatives` always creates a draft. Migration
  `20261222090000_initiative_review` adds `reviewedAt` / `reviewedById`, marks started
  initiatives reviewed and turns proposals into drafts (ADR-038).
- **Fix for the failed Render deploy (`P3009`, `20261221090000_four_setup_steps`):** on
  Render the database owner is not a superuser, so forced row-level security hid every row
  from the migration's `UPDATE`; finished workspaces kept step 7 and the new 0–4 check
  failed. Data changes in that migration and in `20261222090000_initiative_review` now run
  in a `DO` block that lifts forced row-level security for that statement only; the start
  script marks the recorded failure rolled back so it runs again by itself (chapter 24.9).

## 2026-12-20 — Set-up stops at the pillars; the Plan page (slice 35)
- **Set-up is four steps:** Organisation → Vision → Strategic pillars → **Your team**.
  Pillars are the areas the organisation is built around, as the Board set them; nobody
  owns one. The team step invites the **heads of unit** and **Finish set-up** opens the
  Plan page.
- **New Plan page** (sidebar, after the strategy map): the vision above three tabs,
  **Objectives**, **Initiatives** and **Tasks**, with the same boxes per pillar as set-up.
- **Any head of unit adds objectives under any pillar** and owns them ("Yours"); others'
  objectives are read-only with the owner's name. Pillars stay with the Strategy Office.
- **Initiative owners** can rename and delete their own drafts.
- **Tasks tab** shows the initiatives you own or sponsor (all of them for the Strategy
  Office), each task with an owner and a due date.
- The Executive sponsor role is now shown as **Head of unit (executive sponsor)**.
- **API:** element writes open to `OBJECTIVE_AUTHOR_ROLES` (`403 OBJECTIVES_ONLY` outside
  their own objectives); `DELETE /initiatives/:id` for an owner's own draft; the step
  counter runs 0–4 (migration `20261221090000_four_setup_steps`) (ADR-037).

## 2026-12-20 — Set-up, top-down in seven steps (slice 34)
- **New order:** Organisation → **Vision** → **Strategic pillars** → **Objectives** →
  **Initiatives** → **Your team** → **Tasks**. Each screen asks one thing.
- **Vision first.** The plan is created when it is saved, and the plan period is
  pre-filled.
- **Pillars in their own boxes.** There are six boxes, with examples to click, and the
  vision is shown above them.
- **Objectives under each pillar**, and **initiatives under each objective**, saved as
  drafts.
- Every box **saves when you leave it**: type to add, change to rename, clear to remove.
- **Tasks with an owner and a due date** for each initiative, so the timeline and who is
  accountable are set from day one. Tasks without either are flagged.
- **Use different words?** renames the levels (e.g. Themes and Goals).
- **Removed from set-up:** the framework template picker, the level-by-level builder and
  the governance step. Governance defaults apply and are changed in Administration.
- **Administration → Strategy set-up** now reopens vision, pillars, objectives,
  initiatives and tasks.
- **API:** `PUT /onboarding/progress`. `PUT /onboarding/vision` creates the plan, and the
  step counter now runs 0–7 (migration `20261220090000_seven_setup_steps`) (ADR-036).

## 2026-12-19 — Back to the strategy set-up after go-live (slice 33)
- **Administration → Strategy set-up** reopens the set-up wizard's strategy steps:
  pillars, objectives, KPIs and initiatives (step 2), and the vision and plan period
  (step 3). The same help and examples are there.
- In this mode the header reads "Update your strategy", the other steps are hidden, and
  **Save and close** returns to the strategy map.
- **The framework template is locked once live.** Changing it would start the strategy
  map again. Levels can still be renamed, added or removed under the usual rules.
- **API:** `PUT /onboarding/framework` and `PUT /onboarding/vision` now work after go-live.
  A different template answers `409 FRAMEWORK_LOCKED` (ADR-035).

## 2026-12-19 — Editing on the strategy map (slice 32)
- **Add buttons where the item will appear:** a dashed **+ Add objective** at the foot of
  each pillar card, and a **+ Add pillar** tile after the last pillar. They replace the two
  buttons in the page header.
- **Edit and delete** any pillar or objective from its panel: title, code, description and
  owner. A delete that is refused says what is still linked.
- **Selecting a pillar** shows every objective under it with their initiatives.
- **Initiatives on the map:** drafts and proposals are now listed, marked with their status.
  Before, they were missing until approved. Each initiative opens its own page, and drafts
  can be deleted from the map. **Add initiative** opens Propose initiative with the
  objective already chosen.
- **Vision card:** the vision on top, the counts below it in the same card.
- **API:** `GET /elements/{id}` adds `pipeline` (draft and proposed initiatives), and each
  entry in `children` now carries its own `contributors`, `pipeline` and
  `hiddenContributors`.

## 2026-12-19 — Clearer strategy step, and adding pillars later (slice 31)
- **Set-up, strategy step:** each level says what belongs in it, e.g. "The 3 to 6 big areas
  the organisation will focus on", with examples for the chosen framework. Click an example
  to use it.
- KPIs, initiatives, milestones and tasks are folded under **Optional now**, since they can
  all be added later.
- **Strategy map:** a new **Add strategic pillar** button (named after your top level), next
  to Add strategic objective. A new pillar was hard to find before: it was hidden in the
  dialog's "Under" list.
- **Company credit:** "© 2026 D'egisTech. All rights reserved." at the foot of every page
  (sign-in and other signed-out pages, set-up, and inside the app).

## 2026-12-19 — Hosting on Render (slice 30)
- **One production Docker image** (`Dockerfile`) serves the API and the web app from one
  address. Chromium is included for PDF board packs.
- **Render blueprint** (`render.yaml`) creates the database, Redis and the app from the
  GitHub repository. The step-by-step guide is in chapter 24.
- **On every start** the image creates the restricted database role (`sims_app`) if it is
  missing, applies migrations, then starts the API. The web address defaults to the one
  Render gives the service.
- **Fixed for managed databases:** sign-in and invitation lookups no longer need a superuser
  database owner, which Render and most hosts do not give.

## 2026-12-18 — Set-up wizard: add items at every level (slice 29)
- **Strategy framework step:** each level now has its own list with **+ Add another …**:
  pillars, objectives (under a pillar), KPIs (with a unit), initiatives (as drafts),
  milestones (with a due date) and tasks. The definitions of Strategy, Measure, Delivery
  and Tracking come first. The vision and mission step no longer holds the pillars.
- **Draft initiatives can be deleted** (Strategy Office), with their milestones and tasks.
- **Fixed:** saving part of a step no longer moves the wizard to the next step.
- Docker gives Mailpit its own port variable (`MAILPIT_SMTP_PORT`), so pointing the API at
  an email provider never moves Mailpit.

## 2026-10-22 — Welcome email and confirming email addresses (slice 28)
- **Sign-up now sends a welcome email** with a link to confirm the email address. Until it
  is confirmed, a reminder offers to send the link again; everything else works as before.
- **Real email delivery:** step-by-step set-up for Brevo (or any SMTP provider), and
  `npm run mail:test -- you@example.com` to check the settings, explaining any failure.
  Locally, email still goes to Mailpit (http://localhost:8025) until a provider is set.

## 2026-10-22 — Forgot password (slice 27)
- **Forgot your password?** on the sign-in page emails a link to choose a new password. The
  answer is the same whether or not the email has an account.
- The link works once, for 60 minutes; asking again replaces it.
- Choosing a new password signs the account out on every device and sends a "your password
  was changed" email.

## 2026-10-20 — Workspace set-up wizard (slice 26c)
- **Set-up wizard:** after sign-up, the founder is taken through five steps: organisation,
  strategy framework (with a live preview and custom fields), vision and mission with the
  first pillars and objectives, governance defaults, and inviting the team. Progress is
  saved at every step and resumes after "Save and finish later".
- **Finish set-up** opens the workspace on the strategy map, with the pillars and
  objectives already in place.
- **Fixed:** on the strategy map, "Add" now offers existing pillars as parents, so
  objectives can be added under them (the dialog miscounted framework levels).
- The strategy map's banner says "Vision" when it shows the vision because no aspiration is
  set.

## 2026-10-19 — Sign up and accept invitations (slice 26b)
- **Sign up:** organisations create their own workspace from the sign-in page, with the
  founder as administrator.
- **Accept an invitation:** the link in invitation emails now opens a page that shows the
  invitation and lets people join with a new account or their existing one, with clear
  messages for used, expired or invalid links.

## 2026-10-19 — Workspace set-up API (slice 26a)
- **Set-up progress:** where set-up stands, with what each step needs, so the wizard
  resumes where it stopped.
- **One save per step:** organisation (with the financial year), strategy framework
  (template, levels, terminology; the first save creates the plan), vision and plan
  period, and the starting rules, applied directly while setting up.
- **Finish set-up:** the workspace becomes active; set-up steps close afterwards.
- **Custom fields:** add and remove extra fields such as "Budget code" on initiatives.

## 2026-10-19 — Administration screens: people, departments, organisation, audit (slice 25b)
- **Sections by role:** Administration now shows each person only what their roles allow;
  internal audit sees the audit log.
- **Users & roles:** members by status with search, roles and responsibilities; edit roles,
  job title, department and manager; deactivate (with a hand-over warning) and reactivate;
  invite people and resend or revoke waiting invitations.
- **Departments:** a tree with add, edit (rename, recode, move) and delete.
- **Organisation:** settings form, editable by a system administrator.
- **Audit log:** filterable list with before and after values.

## 2026-10-19 — Administration API: people, departments, organisation, audit (slice 25a)
- **Members:** list with roles, status and responsibilities; change roles, job title,
  department and manager; deactivate and reactivate access. Only administrators manage the
  administrator role, and the last administrator is always kept.
- **Departments:** add, rename, recode, nest and delete empty ones.
- **Organisation settings:** read by everyone, changed by a system administrator (name,
  country, currency, time zone, financial year, terminology), with checks.
- **Audit log:** every change, newest first, filterable, for administrators, the Strategy
  Office and internal audit.

## 2026-10-19 — Administration: rules (slice 24)
- **Administration** screen for the Strategy Office, administrators and the MD/CEO:
  RAG thresholds with sliders, health modifiers, override policy, impact and KPI
  thresholds, the escalation ladder, the reporting cycle, and every rule version.
- Edits build one proposal, checked as you type with the server's own rules, with a live
  **impact preview** on today's portfolio before **Propose for approval**.
- Pending proposals lock editing and can be withdrawn; the MD/CEO sees the rules read-only.
- Every placeholder screen is now replaced.

## 2026-10-19 — Rules API with impact preview and MD/CEO approval (slice 8c)
- **Rules overview:** the active ruleset, any pending proposal and every version, each with
  what it changed in plain words.
- **Impact preview:** what proposed rules would change on today's portfolio (initiative
  status, KPI trajectories, delivered-but-low-value work) before anything is saved.
- **Maker-checker:** proposals go to the MD/CEO in Decisions required; approving makes them
  active at once and recalculates health and KPI trajectories; proposals can be withdrawn.
- The ruleset schema now lives in the shared contract, so screen and server validate rules
  the same way.

## 2026-10-19 — Board pack builder screen (slice 23)
- **Board pack builder:** choose a template, a locked cycle, the audience (and pillar for a
  deep dive), tick sections with their page counts, write the executive narrative and pick
  formats; a page-by-page preview shows exactly what the files will contain.
- **Issued packs** with downloads per format, live status while generating, and regenerate
  or retry for the Strategy Office. Executives, sponsors, the Board and internal audit see
  the issued packs; Reports is hidden from everyone else.
- Rows per printed page are now shared by the server and the web app.

## 2026-10-19 — Board pack generation (slice 12c)
- **Background jobs** on Redis (BullMQ) with retries; an inline mode for tests.
- Requested packs are **generated**: PDF printed by headless Chrome from a self-contained
  HTML layout, a PowerPoint deck, and an Excel data appendix, all from the same content as
  the preview and with the same Board audience rule.
- **Download** issued packs by format, and **regenerate** failed or ready packs.
- Demo data: pillar scores are calculated before the demo snapshots are taken.

## 2026-10-19 — Report packs API (slice 12b)
- **Locking a cycle now freezes everything packs need**: initiatives, the strategy tree
  with its scores, KPIs, open decisions, escalations and the year's benefits.
- **Templates and sections** (monthly management report, quarterly Board pack, pillar deep
  dive) shared between the builder and the server.
- **Preview** returns exactly what a pack will contain, with its page count; the Board sees
  sensitive initiatives only as pillar totals.
- **Request packs** in PDF, PowerPoint or Excel; repeats get the next version. **Issued
  packs** list, with Board members seeing the Board's packs only.

## 2026-10-19 — Evidence on the update and review screens (slice 20c)
- **Upload evidence** per milestone on the monthly update, see this period's files, download
  them and remove them until reviewed. Unsaved claims survive an upload.
- The **review panel** lists the evidence for download and marks what is missing.
- **Evidence is now required**: an update cannot be submitted while a claim above last
  month's verified figure has no evidence uploaded this period.
- Downloads keep their full (UTF-8) file names.

## 2026-10-19 — Documents and evidence API (slice 12a)
- **File storage** on local disk (development, tests) or any S3-compatible service
  (production), chosen by settings.
- **Evidence on milestones:** upload (type checked against the file's content, size limit
  enforced while streaming, cleaned names, checksum), list, download as an attachment, and
  remove until reviewed.
- **Evidence per period:** the update form lists and counts each milestone's evidence
  uploaded this period; the review queue no longer flags claims whose evidence is attached.
- **Verifying an update marks its evidence as reviewed**, after which it stays on record.

## 2026-10-19 — Escalation centre screen (slice 22)
- **Escalation centre** page: the organisation's ladder with counts (filters the list),
  the portfolio risk heatmap (select a cell to see and escalate its risks), open
  escalations oldest first, blocked dependencies and the decision log.
- Open an escalation to see who must decide, when it moves up on its own and its history;
  **escalate**, **move down**, **resolve** or **withdraw** with a reason.
- **Raise escalation** and **Log risk or issue** from the page header; the risk dialog now
  lets you choose the initiative (or none, for the Strategy Office).

## 2026-10-19 — Escalations API (slice 8b)
- **Escalation centre API:** the organisation's ladder with open counts per level and items
  oldest first, each with who must decide and when it moves up on its own.
- **Raise** (for an initiative, a logged risk or issue, or the portfolio), **escalate**,
  **de-escalate**, **resolve** and **withdraw**, with permissions for the decider at each
  level, and full level history.
- **Automatic ladder moves** are applied when escalations or the dashboard are read (and on
  demand), each recorded on the day it fell due. Each level gets its own window, so an item
  moved down is not pushed straight back up.
- **Portfolio dependencies** list: blocked and at risk, longest blocked first.

## 2026-10-19 — KPIs & benefits screen (slice 21)
- **KPIs & benefits realisation** page: headline figures, expected vs realised benefits by
  quarter with the forecast and a plain-language reading of the trend, delivered work that
  is not creating value, and the strategic KPI scorecard with trend lines. Year picker in
  the URL.
- **Record KPI actuals** sheet: owners enter their own KPIs, the Strategy Office enters any
  and verifies, with checks before saving; locked periods are read-only.

## 2026-10-19 — KPI actuals and performance API (slice 9a)
- **KPI actuals** per reporting period: owners record their own KPIs, the Strategy Office
  records any KPI and verifies; locked periods are frozen.
- **Trajectory** is now calculated: the latest verified reading against the target due
  next, banded by two new, configurable rules (`onTrajectoryMinPct`, `slightlyBehindMinPct`).
  Verifying a reading also refreshes pillar and objective impact scores.
- **Performance overview** (`GET /performance`): expected vs realised benefits by quarter,
  KPI trajectory counts, the strategic KPI scorecard with six-month trends, and delivered
  work that is not creating value.
- Demo KPI trajectories are calculated by the engine (two demo readings adjusted so the
  wireframe's 9 / 5 / 4 split still holds).

## 2026-10-19 — Update reviews (slice 20b)
- **Reviews** screen for the Strategy Office and sponsors: stage tabs with counts, a queue,
  and a review panel with claims beside verified figures, commentary and risks.
- **Verify** with per-milestone verified figures (live verified completion), **Challenge**
  with a required comment, **Confirm and approve** for sponsors, and optional notes.
- A shared **Conversation** panel on every update — owners can now reply to challenges.
- Reviews appears in the menu only for people who review.

## 2026-10-19 — Monthly progress update (slice 20a)
- **My updates** screen: cards for each update owed this cycle; milestone claims with live
  completion, variance and evidence status; commentary; risks with **Add risk or issue**;
  "I need a management decision"; **Save draft** and **Submit for review**; clear states
  for submitted, challenged, verified, approved and locked.
- The "Before you submit" checklist moved into `@sims/contracts`: the web app runs it live
  and the server runs the same code, with the organisation's threshold now included in the
  update form.

## 2026-10-19 — Dependencies and change requests (slice 19c)
- **Dependencies:** add (initiative picker), change status, remove.
- **Request change** for active baselines — dates and milestones, budget or scope — sending
  only what changes, routed to the right approver; confirmation on the Change requests tab.
- **Change requests** shown in plain words (before → after), with **Withdraw** for pending
  requests.
- One accessible `SearchPicker`, used by the people and initiative pickers.
- API: dependency entries include their id, description and need-by date.

## 2026-10-19 — Editing initiatives (slice 19b)
- **Edit details**, showing only the fields the person may change now and sending only what
  changed; people pickers show the current assignee.
- **Relink objectives** (Strategy Office) with the shared objectives editor (also used by
  Propose initiative).
- **Milestones:** add, edit, remove while the plan is open; title and forecast after
  activation.
- **Tasks:** add with assignee and due date, change status in place, remove.
- API: `can` now lists `editFields`, `changeObjectives`, `planMilestones` and `manageWork`;
  the detail includes the business case and scope; a unit test keeps every editable field
  covered by a permission rule.
- Accessibility fix: some action buttons would have been announced as "EditTechnology
  development" (a lost space in hidden text); they now carry explicit labels.

## 2026-10-19 — Initiative detail (slice 19a)
- Initiative page: header chips and facts, notices, execution and impact, **Why this
  status?** with the override, milestones with contribution, planned-vs-actual chart, risks,
  dependencies, activity; tabs for milestones and tasks, risks, dependencies and change
  requests (tab in the URL).
- Lifecycle moves (approve, activate, hold, resume, close, cancel, return for rework) with
  reasons where required and the server's explanation when refused.
- Health override and its removal, with reason and expiry.
- API: the initiative detail now says what the caller may do (`can`), computed with the
  same rules that enforce each action.

## 2026-10-19 — Propose initiative, department filter, export (slice 18b)
- **Propose initiative** page: details, strategic fit (objectives with weights and a
  primary), people, baseline and budget; save as draft or submit; server errors shown on
  their fields; confirmation on the register's Pipeline tab.
- Reusable, accessible **people picker** (searches the directory; optional role filter).
- Register: **department** filter, **Export to Excel** of the current view, **Propose
  initiative** button for the roles allowed to propose.
- API client: file downloads with the same sign-in and refresh handling as JSON calls.
- Validation: an empty field now reads "Required" even when its minimum is longer.

## 2026-10-19 — People, departments and register export (slice 18a)
- `GET /members`: people directory for pickers — active members by name, searchable by
  name, email or job title, filterable by role and department, paged.
- `GET /departments`: departments by name with member counts.
- `GET /initiatives/export`: the register as an Excel workbook with the screen's filters,
  order and visibility (restricted initiatives never included); typed cells, frozen header
  and filters, and an About sheet describing the export.
- `API_ROUTES` can describe file downloads (`produces`); the OpenAPI document shows them as
  binary responses.
- Dependencies: `exceljs` added; its outdated `uuid` replaced through an npm override, so
  `npm audit` reports no vulnerabilities.

## 2026-10-19 — Initiative register (slice 17)
- Register screen: tabs with counts, search, pillar filter, health chips, sorting and
  paging — all kept in the URL, so views can be shared and dashboard tiles open it
  pre-filtered; broken filter values fall back to defaults.
- Rows show execution against plan (bar, planned tick, pp variance), health, impact and last
  update with overdue flags; sensitive initiatives are marked "Restricted".
- Fixed before release: pausing after a space in the search box dropped the space.
- Tests: screen-level waits raised to 5 s, as screens load on demand and a full parallel
  run can take over a second to show one.

## 2026-10-19 — Strategy map (slice 16)
- Strategy map screen: plan header, aspiration banner with totals per level, pillar cards
  with execution bars and objective cards (headline KPI, initiatives, health in words), and
  a detail panel with KPIs (baseline, target, actual, progress) and contributing
  initiatives. Uses each organisation's own level names; selection kept in the URL.
- Add an objective (or any element) from the map, for the Strategy Office.
- Dashboard: reporting-cycle widget in the sidebar and the progress-bar legend (the rest of
  wireframe page 2).
- Validation messages in plain English ("Required") on server and web app, from the
  contract.
- Fixed: optional fields left blank (e.g. an element's code) blocked the form.

## 2026-10-19 — Command Centre screen (slice 15)
- The dashboard screen: cycle tracker, headline tiles, pillar performance (execution and
  impact), delivery-vs-value matrix, initiative monitoring, decisions, escalations and
  milestones — all from one API call, with skeleton loading, empty and error states.
- Decide in place: approve, reject (with reason) or defer (with a date) from "Decisions
  required", validated with the contract's rules; only the decision owner sees **Review**.
- "View" narrows the dashboard to one pillar and is kept in the URL.
- Shared formatting (dates as written; deadlines in the organisation's time zone), a modal
  dialog and a select control added to the design system; screens load on demand.
- Accessibility: a bar with nothing measured is no longer announced as a meter without a
  value (caught by the automated axe check).

## 2026-10-18 — Web app foundation (slice 14)
- React app on TanStack Router and TanStack Query, styled with Tailwind v4 design tokens
  taken from the wireframes (all text pairs WCAG AA); Radix primitives for dialogs and menus.
- Design system: Button, Card, Badge and HealthBadge, Field/Input/Textarea, Alert, Meter,
  PageHeader, Skeleton, EmptyState, ErrorState, Spinner.
- App shell: grouped sidebar with "due" badge, mobile drawer, account menu with workspace
  switching and sign-out, skip link.
- Sign-in with the contract's validation; sessions restored from the refresh cookie; access
  token in memory only; one shared refresh, serialised across tabs; safe post-sign-in
  redirects (ADR-025).
- Typed API client and query hooks generated from `API_ROUTES`.
- Tests: sign-in flow, session restore, client refresh behaviour, and axe accessibility
  checks.

## 2026-10-18 — OpenAPI reference and drift tests (slice 13b)
- `API_ROUTES` in `@sims/contracts` describes all 76 endpoints (access, schemas, status);
  role lists and labels moved into the contract.
- Generated OpenAPI 3.1 document at `/api/openapi.json` and an interactive reference at
  `/api/docs` (Scalar, pinned with SRI under a nonce-based CSP); off in production unless
  `API_DOCS=true` (ADR-024).
- Drift tests: every server route must be in the contract with matching access, status,
  rate limit and schemas; every e2e response is validated against its schema; the document
  is validated against the OpenAPI 3.1 specification.

## 2026-10-18 — API contracts (slice 13a)
- New package `@sims/contracts`: every request and response of the API as zod schemas with
  TypeScript types, shared by the server and the web app (ADR-023).
- The server's request schemas moved into the package; its services now return the
  contract types, so the compiler enforces the API shape.
- Database enums are copied into the contract on `db:generate`, with a test that fails if
  they drift.

## 2026-10-18 — Command Centre dashboard (slice 10)
- `GET /dashboard`: cycle tracker with stages, headline tiles, pillar performance,
  delivery-vs-value matrix, watchlist, decisions, escalations by ladder level and milestones
  due in the next 14 days — for the whole plan or one pillar/objective, respecting
  sensitive-initiative visibility.
- Pillar and objective scores and health are now calculated from initiatives and KPIs and
  kept current after every recalculation and status change (ADR-022). The demo seed uses the
  same code, so its pillar figures are calculated rather than copied from the wireframes.
- Queries inside one transaction now run one at a time (a transaction is one connection).

## 2026-10-18 — Governance (slice 8a)
- Risks and issues: register with the 5×5 heatmap, filters and counts; risks scored from
  likelihood × impact; health re-runs when items change (critical-issue cap).
- Decisions required (due dates, overdue, deferral that reappears) and the decision log;
  "I need a management decision" on an update creates a decision for the sponsor.
- Change requests (maker-checker) for active baselines: routed to the MD/CEO (baseline) or
  sponsor (budget, scope), never approved by the requester, re-validated and applied on
  approval, withdrawable. Active baselines are now locked for everyone, the Strategy Office
  included (ADR-021).

## 2026-10-18 — Reporting cycle (slice 7)
- Periods: open with deadlines in working days at 17:00 in the organisation's time zone
  (daylight saving handled), advance stages, lock with progress and report snapshots;
  cycle tracker with "Day N of M" and counts.
- My updates; the update form with lines, live evaluation (claimed, planned, variance,
  health preview), checklist and comment thread; save draft and submit.
- Strategy Office verification (never above the claim), challenges with reasons, sponsor
  confirmation, review queue; health recalculated at each step.
- Locking turns unreported initiatives Unknown (unless forced Red) and freezes the numbers
  Board packs use.

## 2026-10-18 — Delivery API, write side (slice 6c)
- Propose/draft initiatives (code suggested from the pillar), edit with per-initiative
  permissions, replace objective links, lifecycle with readiness checks and reasons.
- Milestones, tasks (assignee may update status) and dependencies (loop detection,
  blocked-since clock). Every change recalculates health in the same transaction.
- Baseline locked once active (Strategy Office only, recorded as `BASELINE_CHANGED`).
- `activatedAt`: updates are owed only for periods after activation — fixes a new
  initiative being flagged for a cycle it was not part of (found by tests).

## 2026-10-18 — Delivery API, read side (slice 6b)
- Initiative register: tabs and health chips with counts, filters (element subtree,
  department, search on code/title/owner), sorting (worst first by default), pages;
  sensitive initiatives excluded from rows and counts.
- Initiative detail: execution, health with reasons and override, milestones with
  contribution and overdue days, risks, dependencies, KPIs, history, readable activity.
- Health recalculation service (reports what changed); manual trigger for the Strategy Office.
- Overrides with role rules from the ruleset (sponsors only on their own initiatives),
  mandatory reason, capped expiry.
- Injectable clock for all date-dependent logic.
- Fix found by tests: compare stored JSON canonically (jsonb reorders keys).

## 2026-10-18 — Rules engine (slice 6a)
- Verified and planned completion from milestones (planned from each milestone's window).
- Health: progress band, critical-issue and blocked-dependency caps, overdue critical
  milestone forces Red, missed update in the last locked period → Unknown; plain-language
  reasons for "Why this status?"; override expiry.
- Demo seed now calculates planned progress and health with the engine and verifies them
  against the wireframes.
- Missing updates: "Update overdue" flag once the open period's deadline passes;
  Unknown only when the period locks without an update (ADR-016).

## 2026-10-18 — KPI management (slice 5b)
- Create, edit, move and delete KPIs; interim targets saved as a list; organisation-wide
  codes (`K01…`).
- Definition rules: target on the right side of the baseline, complete ranges for
  within-range KPIs, targets inside the plan period, KPIs only on levels that allow them.
- KPIs with recorded actuals are protected from deletion.
- Plan KPI list (grouped by top-level element) and KPI detail with targets, recent actuals
  and linked initiatives; shared KPI view used by every screen.

## 2026-10-18 — Strategy API (slice 5)
- Plans from five framework templates (pillars, Balanced Scorecard, OKRs, public sector,
  custom); edit plan details.
- Levels saved as one ordered list with safety rules (no moving/removing levels that hold
  items; no switching off KPIs in use).
- Elements: create with generated codes, edit, move one level up, reorder, delete when empty.
- Strategy map read model (one call, fixed query count) and element detail with KPI
  progress to target and contributing initiatives; sensitive initiatives hidden but counted.
- Owner/sponsor ids validated against active members of the tenant.
- Shared helpers: audit recording, decimal→number, person references, unique-violation detection.

## 2026-10-18 — Invitations (slice 4b)
- Mail module: `Mailer` port with an SMTP implementation (Mailpit locally); HTML and text
  emails with escaped user input.
- Invite, list, resend and revoke (System Admin / Strategy Office); public lookup and accept.
- One-time hashed tokens (7-day expiry); re-invite replaces; seat limit includes pending
  invitations; only System Admins can grant System Admin; existing users link a workspace
  with their password; acceptance verifies the email.
- `sims_invitation_by_token_hash()` lookup; shared secure-token helper.

## 2026-10-18 — Documentation
- Documentation set in `docs/` with a PDF/HTML build (`npm run docs:build`).

## 2026-10-18 — Authentication (slice 4a)
- Sign-up creating an organisation (trial subscription, founder roles, default ruleset).
- Sign-in, refresh-token rotation with reuse detection, switch workspace, sign-out, `/auth/me`.
- Global guards (rate limit → access token → roles); tenant context per request.
- API conventions: `/api/v1`, Problem Details errors, zod validation, request ids,
  security headers, CORS, rate limits with `Retry-After`.
- `sims_auth_memberships()` sign-in lookup; RefreshToken made user-scoped.
- Demo users can sign in (password `Meridian-demo-2026`).

## 2026-10-17 — Rules, ladder and demo data (slice 3)
- Ruleset configuration schema (RAG, modifiers, overrides, ladder, reporting cycle, impact).
- Configurable escalation ladder (1–10 levels) with named level history.
- Tenant deletion by cascade.
- Meridian demo seed reproducing every wireframe number, with integrity tests.

## 2026-10-17 — Tenant isolation (slice 2)
- Row-level security on every tenant table; append-only audit; ~40 CHECK constraints;
  one active ruleset per organisation.
- Tenant-scoped Prisma client and tenant context; validated environment; `/health`.

## 2026-10-17 — Foundation (slice 1)
- Monorepo (npm workspaces), Docker infrastructure (Postgres, Redis, Mailpit).
- Data model (≈40 tables) with composite tenant keys and UUIDv7 ids; first migration.
