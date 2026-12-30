# 18. Web app

`apps/client` is the SIMS web app: React 19, built with Vite, talking only to the API
through the typed client generated from `@sims/contracts` (ADR-025).

## 18.1 Stack

| Concern | Choice | Why |
|---|---|---|
| Routing | TanStack Router | Type-safe routes and search params (register filters live in the URL) |
| Server data | TanStack Query | Caching, background refresh, retries, loading/error states |
| API calls | `request(operationId, input)` | Path, query, body and result typed from `API_ROUTES` |
| Forms | react-hook-form + zod | Validates with the same schemas the server uses |
| Styling | Tailwind CSS v4 | Design tokens as CSS variables; no runtime cost |
| Accessible primitives | Radix UI | Dialogs, menus, popovers with correct focus and keyboard handling |
| Icons | lucide-react | Consistent stroke icons, tree-shaken |
| Fonts | Inter, JetBrains Mono (self-hosted) | No third-party font requests |
| Tests | Vitest, Testing Library, axe-core | Behaviour as users see it; WCAG checks in every screen test |

## 18.2 Structure

```
src/
  app.tsx, router.tsx     providers, route tree and sign-in guard
  auth/                   session provider and hooks (useAuth, useSession)
  lib/api/                typed client, errors, in-memory token, query hooks
  components/ui/          design system: Button, Card, Badge/HealthBadge, Field, Alert,
                          Meter, PageHeader, Skeleton, EmptyState, ErrorState, Spinner
  components/layout/      app shell (sidebar, mobile drawer, user menu) and navigation
  features/<screen>/      one folder per screen
  styles/index.css        design tokens
```

## 18.3 Design system

Navy and gold (ADR-045): a cool light-grey canvas, white cards with a soft two-layer
shadow and 12px corners, a **deep navy** sidebar whose current page has a gold marker,
selected tabs underlined in gold, table headings in small capitals, initiative codes as
navy chips, people shown with their initials in a gold circle. Headline pages (Command
Centre, Performance) open with the shared navy `HeroBanner` and use `StatTileBody` for
their figures (`components/ui/`); Oversight too. Every other page header carries its context
line in gold small capitals; checkboxes, radios and sliders use the brand navy,
**navy** for actions and execution, **gold** for strategic impact, and soft status tints
(green on track, amber at risk, red delayed, grey unknown). Every text/background pair meets
WCAG AA contrast (checked when the palette was defined). Status is never shown by colour
alone — badges always carry their word ("At risk"). Health labels come from one table
(`lib/health.ts`), so every screen says the same thing.

### Page layout: headers, back buttons and switches (slice 54c)

Every page is put together the same way, from shared pieces in `components/ui/`:

- **`PageHeader`**: the way back, the gold context line, the title, and the page's
  actions **on the title's row** at the right (the main action in navy, the others
  outlined), with the description underneath. The row wraps as a whole: on a narrow
  screen the actions drop below the title and then wrap among themselves, so they never
  sink to the description line, stack unevenly or run off the screen.
- **`BackLink`**: a small outlined button with a left arrow, always worded "Back to …"
  ("Back to initiatives", "Back to the project"), above the title of every page reached
  from another: Add initiative, an initiative, a project and its uploads, a meeting, the
  meetings upload, an indicator and its upload, the plan's bulk set-up and Record KPI
  actuals. It takes the same props as the router's `Link`, typed per route.
- **`Segmented`**: the two-or-three-way switch between views of one list (Watching /
  Archived, Your meetings / All meetings, people by status); Oversight's switch uses the
  same look (`segmentFrame`, `segmentOption` in `styles.ts`).
- **Button looks** (`buttonVariants`) live in `styles.ts`, shared by `Button`, `BackLink`
  and links styled as buttons. A card's actions sit together in its header, not split
  between the header and the body; repeated row actions (Add task on each workstream) are
  outlined, so the navy stays for the page's main action.

### Light and dark mode (slice 53)

Each person chooses **Light**, **Dark** or **Match device** (the default, which follows
the computer's or phone's own setting and changes with it). The sun or moon button beside
the account menu (beside the bell on phones, top right on the signed-out pages) switches
between light and dark in one click; the account menu's **Appearance** group also offers
Match device. The choice is kept in this browser (`localStorage`, key `sims-theme`), not
on the account, and other open tabs follow it at once.

Dark mode is the same design tokens given dark values (`html[data-theme='dark']` in
`styles/index.css`), so every screen follows without its own styling: cool blue-grey
surfaces rather than black, soft white text (about 14:1, no glare), and lighter brand and
status colours that read on dark. The navy sidebar and banners keep their colours. Every
text and background pair still meets WCAG AA; most are 6:1 or more. Filled buttons use
`text-on-primary` and `text-on-danger`, which turn dark on the lighter dark-mode fills;
the `dark:` variant is there for the few places that need more (selected view switches,
the banner edge). `public/theme-init.js` applies the choice before the page paints, so a
dark choice never flashes white; it is a file, not an inline script, so the security
policy (scripts from this site only) allows it. `lib/theme.ts` keeps the choice, follows
the device and other tabs, and sets the phone's browser bar colour.

### Help: the User Guide in the app (slice 54b)

A **?** beside the bell (in the phone's top bar, and top right on the signed-out pages)
opens the User Guide in a new tab at the part about the page you are on; the account menu
has **User guide** too. The guide is the same one as the PDF (`docs/user-guide/`), built
for the web by `scripts/build-user-guide.mjs --web` into `public/guide/` whenever the
client's `dev` or `build` script runs, so every deploy carries the current guide at
`/guide/index.html`. That folder is generated and not committed. The web edition loads
its pictures as you scroll and has a bar with **Print or save as PDF** (a script file,
for the security policy) and **Back to SIMS**. It needs no sign-in: it shows only the
sample organisation.

`lib/help.ts` maps each address to a fixed anchor in the guide (headings written
`## Heading {#id}`), most specific first, with Administration's sections by `?section=`;
an address it does not know opens the guide at the start. `help.test.tsx` fails if the
map names an anchor the guide does not have, and the builder fails if an anchor is used
twice, so renaming a heading cannot quietly break a link.

Every page ends with the company credit, "© 2026 D'egisTech. All rights reserved." It is
written once, in `components/layout/site-footer.tsx` (`COMPANY`), and the year is the
current one.

## 18.4 Sessions and security

- The **access token is kept in memory only**, never in localStorage; the refresh token is an
  httpOnly, SameSite=Strict cookie the page cannot read. A reload restores the session via
  `POST /auth/refresh`.
- An expired access token is renewed **once**, transparently, and the request retried.
  Concurrent failures share one refresh, and refreshes are serialised **across tabs** with
  the Web Locks API — otherwise two tabs refreshing together would look like token theft to
  the server's reuse detection and sign the user out.
- Signing out (or switching workspace) clears all cached data.
- After sign-in, the app returns to the page the user wanted, accepting only same-site paths
  (no open redirects).
- In development, every response is checked against its contract schema and mismatches are
  logged.

In development the Vite server proxies `/api` to the API on port 3000, so the app and the API
share an origin and the refresh cookie works without CORS.

## 18.5 Accessibility

Skip link to the main content; landmarks (`nav`, `main`); `aria-current` on the active page;
labelled form fields with errors linked by `aria-describedby` and announced; visible keyboard
focus everywhere; reduced-motion respected; every page sets the browser tab title. Screen
tests run axe-core and fail on any WCAG 2.1 A/AA violation.

### Error messages

Every error says what to fix and where (ADR-052):

- **Validation wording** is plain English for every schema, on the server and in forms
  alike (`packages/contracts/src/zod-messages.ts`): "This is required", "Use at least 2
  characters", "Choose one from the list", "Enter a date, like 31/12/2026". A schema's own
  message (such as "The meeting must end after it starts") always wins.
- **Every error box names the fields** the server refused, as people know them
  (`errorMessage` in `lib/api/errors.ts`): "End time: The meeting must end after it
  starts." for one, or "Please check:" and one line per field for several. Field names
  come from a short list (`endTime` → End time, `assigneeId` → Given to, `jobTitle` →
  Designation) or are spelled out from the name; list items say which ("Attendees (item
  2)"). Server faults and lost connections keep their own plain messages.
- **Forms check first and mark the field.** The schedule-meeting dialog checks the name,
  the date and that the meeting ends after it starts before sending; the field turns red
  with the reason under it ("Choose a time after the start (8:30 AM)") and the box at the
  top says "Please fix the field marked below." `fieldError(error, path)` puts the
  server's message for a field under that field too.

### Alerts

The **bell** at the top of the sidebar (in the top bar on a phone) shows how many alerts
are unread and opens the Alerts page (it is not in the sidebar, ADR-062). The Alerts page lists who
changed what on your work, newest first. Unread alerts are marked with a dot. Opening one
marks it read and goes to the item, and **Mark all read** clears the rest. Below the list,
each person chooses alert emails: as they happen, once a day, or never (chapter 28).

### Latest response

Beneath each plan task, project task and action item, and at the top of an initiative's
overview, a **Latest response** box shows where the work stands in its holder's words, with
who wrote it and when (chapter 13.11, ADR-053). Whoever may respond sees **Add a response**
or **Update**. Each response replaces the last one. **Clear it** removes it. The holder can
also respond from My work.

## 18.6 Commands

| Command | Does |
|---|---|
| `npm run dev:client` | App on http://localhost:5173 (start the API too) |
| `npm test -w @sims/client` | Tests |
| `npm run typecheck -w @sims/client` | Type-check |
| `npm run build -w @sims/client` | Production build in `apps/client/dist` |

Screens not yet built show a "being built" placeholder inside the real shell.

## 18.7 Screens

Each screen lives in `features/<screen>/` and loads on demand (its own small bundle).

**Sidebar and tabs (ADR-062).** Pages that answer the same question share one sidebar
entry and a row of tabs above the page, so the sidebar stays short:

| Sidebar entry | Tabs | Who sees each tab |
|---|---|---|
| Command Centre | Overview (`/`), Oversight (`/oversight`), Quarterly review (`/realignment`), Board questions (`/questions`) | Overview and Board questions: everyone. Oversight and Quarterly review: the Strategy Office, administrators, the MD/CEO and the Board |
| Monthly updates | My updates (`/my-updates`), To review (`/reviews`) | My updates: everyone. To review: the Strategy Office, administrators, executive sponsors and the MD/CEO |

Each tab keeps its own address, so links in emails and alerts open it directly, and the
sidebar entry stays marked on any of its tabs. The tabs are hidden when someone can open
only one of them. A reviewer with no updates of their own goes from **Monthly updates**
straight to **To review**. The tabs are defined once, in `components/layout/nav.ts`
(`SECTIONS`), and drawn by `components/layout/section-tabs.tsx`.
Formatting is shared (`lib/format.ts`): calendar dates are shown as written; deadlines and
timestamps in the **organisation's** time zone, so everyone sees the same deadline.

### Signed-out pages (`/login`, `/signup`, `/forgot-password`, `/reset-password`, `/verify-email`, `/accept-invitation`)

All three share one layout: the brand panel on wide screens and a single form column.
The brand panel is deep navy with the SIMS mark, an illustration (three pillars rising,
initiatives joined by a gold line of verified value climbing to the target, two read-out
cards), "Completion is not success." and three promises. The illustration is an inline SVG
(`components/brand/strategy-illustration.tsx`) and the mark is `components/brand/logo.tsx`
(also the favicon); a licensed photograph can replace the illustration later without other
changes.

- **Sign in** links to sign-up ("Set up a workspace for your organisation") and to
  **Forgot your password?**, carrying the email already typed. After a reset it shows "Your
  password was changed".
- **Forgot password** (`/forgot-password`, signed-out only): one email field, checked with
  the contract schema. The answer is always "If an account uses this email, we have sent it a
  link", whether or not it exists, with what to do if nothing arrives.
- **Reset password** (`/reset-password?token=…`, where the email links; open whether signed
  in or not) checks the link first and names the account, then asks for the new password
  twice (12+ characters, matching). Success signs this browser out too and returns to sign-in.
  An invalid, used or expired link (also one that expires while the page is open) gets its own
  explanation with **Ask for a new link**.
- **Sign up** (`/signup`, signed-out only) creates an organisation's workspace and its
  first administrator. *Your organisation:* name, optional workspace address, sector,
  country, currency and time zone (the browser's own zone when known). *Your account:* name,
  job title, work email and a password of at least 12 characters. Fields are checked with
  the contract's sign-up schema before anything is sent. An email that already has an
  account shows on the email field with a "Sign in instead" link; a taken address shows on
  its field. Success signs the founder in.
- **Confirm email** (`/verify-email?token=…`, where the welcome email links; open whether
  signed in or not) confirms the address and says so, with **Continue to SIMS** (signed in;
  the session is refreshed so the reminder goes away) or **Sign in**. An invalid or expired
  link explains how to get a new one.
- **Email reminder.** Until the address is confirmed, the app and the set-up wizard show "Confirm
  your email address: we sent a link to …" with **Send the link again**; it says when a new
  link is on its way or was sent too recently.
- **Accept an invitation** (`/accept-invitation?token=…`, where invitation emails link;
  open whether signed in or not) looks the invitation up first and shows the organisation,
  who invited them, their roles, job title and expiry. Someone new gives their name and a
  password (12+ characters); someone who already uses SIMS gives their existing password,
  and the workspace is added to their account. Signed in as someone else, a note says
  accepting switches account. A missing, invalid, used, expired or closed link gets its own
  explanation and a link to sign in. Success signs them into the organisation. The name the
  inviter typed is pre-filled; when work is waiting ("Work is waiting for you: 1 initiative
  to own and 2 tasks"), joining accepts it and opens **My work**.

### Command Centre (`/`)

One call to `GET /dashboard` (chapter 16) feeds every panel:

| Panel | Shows | Goes to |
|---|---|---|
| Header (navy) | Plan and snapshot date, "Good morning, Amara" (organisation time zone), the title, **View** picker, and **Portfolio health**: one bar split into on track, at risk, delayed and unknown (only when any), each also written with its count and share | — |
| Cycle tracker | Each stage done / in progress / upcoming, its deadline and count ("29 of 32 in"); the current stage is highlighted in gold | — |
| Headline tiles | Active, on track (% of portfolio), at risk, delayed, unknown (only when any), updates outstanding; each with an icon in its status tint, on one row on wide screens | Register filtered by health; My updates |
| Pillar performance | Execution (navy) and strategic impact (ochre) per pillar; "not measured yet" when there is no figure | Click a pillar to narrow the dashboard to it |
| Delivery vs value | The four quadrants with counts; expandable list of initiatives per quadrant | Benefits view |
| Initiative monitoring | Worst five initiatives: health, verified progress with the planned mark | Register |
| Decisions required | Most urgent three, due/overdue; **Review** opens a dialog to approve, reject (with reason) or defer (with a date) — only for the person who must decide | — |
| Escalations | Highest-level first, with the organisation's own ladder names and counts per level | Escalation centre |
| Milestones · next 14 days | Due date, initiative, critical, slip; overdue count | — |

Below the watchlist a legend explains the bars (verified weighted completion; the tick is
planned completion today). The sidebar shows the reporting cycle on every screen ("Day 6 of
8 · Sponsor review", with a progress bar). Its links are spaced to fit a laptop screen;
on a shorter window the list scrolls without showing a scroll bar.

**View** narrows everything to one pillar; it is kept in the URL (`/?elementId=…`), so a
scoped dashboard can be bookmarked or shared. Loading shows a skeleton of the layout;
failures explain themselves and offer **Try again** (server errors are retried twice
automatically first); every panel has an empty state.

### Workspace set-up (`/setup`)

A full-screen layout (no sidebar): a header with "Step n of 4" and a progress bar, the four
steps on the left, the open step on the right. Set-up covers only what the Strategy Office
sets for the whole organisation: where it is going, the pillars it is built around, and the
heads of unit who take it from there (ADR-037). Objectives, initiatives and tasks are added
afterwards on the **Plan** page. While the organisation is `ONBOARDING`, the Strategy Office
and administrators who open any page are taken here; other roles use the app as normal.
The open step is in the URL (`?step=`), and only steps up to the one after the last saved
can be opened, so a reload or sign-in returns to the same step.

- **Footer.** Back, **Save and finish later** (saves, then signs out: signing in again
  resumes at the next step) and **Continue**.
- **1 · Organisation:** name, sector, country, currency, time zone, financial year start.
  Sign-up saves it, so set-up opens on the vision.
- **2 · Vision:** "Where is your organisation going?" The vision comes first, then mission,
  aspiration and values. Below them is the plan period, already filled in with three
  financial years. The first save creates the plan, with the strategic pillars framework.
- **3 · Strategic pillars:** the vision shown above **six numbered boxes**, one pillar each,
  with click-to-add examples. Pillars are the areas the organisation is built around, as the
  Board set them: nobody owns a pillar, everyone drives them. Each box saves when you leave
  it or press Enter (a filled empty box adds, a changed one renames, a cleared one or ×
  removes); a spinner then a tick show the save. Continue needs at least one pillar.
  **Use different words?** (folded) renames the two levels, e.g. Themes and Goals. It is
  the word for all of them: a pillar's own name, or a numbered name, is refused under the
  field, so every pillar stands on its own (P1, P2, P3…).
- **4 · Your team:** "Invite your heads of unit", by work email and roles, with **Head of
  unit (executive sponsor)** ticked by default, and the waiting invitations (resend,
  revoke). **Finish set-up** makes the workspace active, refreshes the session and opens
  the Plan page.
- **After go-live** (Administration → **Strategy set-up**, `/setup?step=2`): the Strategy
  Office and administrators can reopen the vision and pillars. The header reads "Update your
  strategy" with **Back to the app**; **Save and close** returns to the strategy map.

Governance rules are not part of set-up: the defaults apply from sign-up, and the Strategy
Office changes them in Administration, with MD/CEO approval.

### Changing a due date

On initiative tasks, project tasks and meeting action items, whoever may edit them sees a
calendar button (**Change the due date of …**). The dialog asks for the **New due date**
and, optionally, **Why it moved**; the reason goes to the audit log. Once a date has moved
the row says "moved from 10 Dec 2026" (", 2 moves" after more), and Oversight's overdue
list says "date moved once" / "date moved 2 times". People holding the work change only
its status.

### Board questions (`/questions`)

Every question and intervention the reader can see (chapter 33), filtered by status with a
count on each filter (the default is *Waiting for an answer*); open interventions are
flagged at the top. Each thread names its subject with a link, and offers Reply and Close
as allowed. The same thread panel ("Questions and comments") sits on Plan → Questions,
and under a strategy element's panel: a kind (Question, Comment, and Intervention for the
Board and group executives), the text, and the threads newest first. On an initiative they
are in its **Conversation** tab instead (`features/initiative/conversation-card.tsx`,
chapter 33.8): its submitted updates with their review and talk, and its threads, as one
stream oldest first, with the same box at the bottom (`StartThread`, `Thread`).

### Quarterly review (`/realignment`)

For the Strategy Office, administrators, the MD/CEO and the Board, the third tab of the
Command Centre (chapter 30). The open review shows first; **Review** picks a past one (kept in the
URL, `?review=`). The Strategy Office and MD/CEO see **Start the Q1 2027 review** when none
is open.

- **The review card:** who started or closed it and when, "12 of 27 decided · 2 pause", the
  closing summary; **Discard** and **Close the review** while open, and **Continue the
  rest (N)** while some are undecided.
- **Objectives with nothing in delivery:** each linked to the strategy map.
- **Initiatives in delivery:** those needing attention first. Each row has the code and
  title (linked), health and on-hold badges, pillar, owner and priority, done against
  planned, broken assumptions in red and early warnings. On the right: the decision badge,
  priority ("(was 2)" when changed) and reason, and once closed "Moved to On hold".
  **Decide** / **Change** opens a dialog: four decision cards saying what each does for
  this initiative, a priority from 1 to 5 and the reason (required unless it continues).
- **Close the review** says what will happen ("1 stopped, 1 resumed, 1 new priority"),
  takes an optional summary, and is disabled while any initiative is undecided.

### Oversight (`/oversight`)

For the Strategy Office, administrators, the MD/CEO and the Board, the second tab of the
Command Centre (ADR-042). The header has the plan name and **Show: The whole plan / one pillar**
(kept in the URL, `?pillar=`).

- **Three totals:** Missing (gaps in the plan to fill), Overdue (dates that have passed),
  Off track (delayed or at risk); each jumps to its section.
- **Who to follow up with:** the ten people with the most to act on, with their counts per
  group; overdue counts stand out. People invited, not joined yet, say "(invited)".
- **Missing, Overdue, Off track:** one card per check that found something ("Tasks overdue
  · 3"), saying what it means and what to do. Each row links to the initiative (for its
  milestones and tasks too) or, for pillars and objectives, to the strategy map; under it,
  its initiative and pillar; on the right, who should act ("Strategy Office" when it is
  theirs) and a badge (amber overdue or at risk, red delayed or invitation expired;
  for **Initiatives slipping**, "Early warning", with the sign written under the item). Five
  rows first, then **Show all**. Checks with nothing found are listed in one line: "Nothing
  else: …" or "All clear: …".

**The plan / Projects and meetings** under the header switches the page (kept in the URL,
`?view=delivery`). Projects and meetings (chapter 16.5) shows four totals (running
projects, off track, overdue project work, overdue action items), then:

- **Projects:** running projects worst first, with owner, status, health, share done,
  overdue tasks and milestones, end date ("Past end" in red) and parts with no lead.
- **By department:** project parts, open and overdue tasks and milestones, and open and
  overdue action items held by the department's people.
- **Overdue:** project tasks, key milestones and action items past their date, each
  linking to its project or meeting, with who holds it ("Name, Designation") and how late.
- **Who to follow up with** and, for the Strategy Office and administrators, **Meetings**:
  coming up, without minutes, and overdue action items in confidential meetings (counted,
  not listed), with a link to the register.

Anyone else reaching the address is told the page is for the Strategy Office, MD and Board.

### Plan (`/plan`)

Where the plan is filled in under the Board's pillars, in the sidebar after the strategy map.
The header has the plan name and a link to the strategy map; the vision is shown above three
tabs (the open one is in the URL, `?tab=`). Every list uses the numbered boxes from set-up,
saving as you go.

- **Objectives:** one card per pillar ("Strategic pillar 1 · P1, Customer growth") with its
  objectives. **Any head of unit** (Executive sponsor role), the MD/CEO and the Strategy
  Office can add objectives under **any** pillar. What a head of unit adds is theirs: it is
  marked **Yours**, and they can rename or remove it. Objectives someone else owns are shown
  read-only with "Owner: name". People who do not run a unit see the list only.
- **Initiatives:** for each pillar, every objective with the work that delivers it. A new
  initiative starts as a **draft** owned by whoever added it; the owner can rename or remove
  their own draft, and the Strategy Office any. Under each box: status, owner and a
  **To be reviewed** (amber) or **Reviewed** (green) marker; there is no approval step. Custom
  fields for initiatives are folded at the end, for the Strategy Office.
- **Tasks:** one card per initiative: every initiative for the Strategy Office, and the ones
  they own or sponsor for everyone else. Each task has a name, an **owner** and a **due
  date**; a task missing either is flagged. The owner list has members, then **Invited, not
  joined yet**: such a person is emailed the task, the row notes it ("has been emailed this
  task and gets it on joining", or that the invitation expired), and it is theirs on
  joining. The first task of an
  initiative starts its first milestone, "Delivery", due on that task's date (or at the end
  of the plan).
- **Bulk set-up from a spreadsheet** (header link, Strategy Office and administrators):
  opens the page below.

### Bulk set-up (`/plan/bulk`)

Three numbered cards (ADR-041):

1. **Download the template:** the Excel workbook, current pillars filled in.
2. **Upload the filled-in template:** SIMS checks it at once; **Upload it again** after
   fixing the file.
3. **Check and confirm:** a table per sheet: row number, name, the item it goes under,
   owner ("Ngozi Eze (invited)"), dates and budget, and **Will be added**, **Already there**
   or **Problem** with the reasons listed under it. With problems, a red message says
   nothing is added until every row is right, and only the rows with problems are shown
   (a checkbox shows them all). With none, **Add 7 items to the plan** adds everything;
   the confirmation says what was added and how many invitees were emailed, with a link
   back to the plan.

Others reaching the address are told the Strategy Office sets up in bulk, and pointed to the
Plan page.

### Strategy map (`/strategy`)

"From strategy to execution", from `GET /plans/current/map` and `GET /elements/:id`:

- **Header:** plan name, version and approval date; the chain of the organisation's own
  framework levels ("Pillar → Objective → KPI → initiative" — whatever the levels are called).
- **Aspiration banner:** the plan's aspiration (or vision) on top, and below it, in the same
  card, totals for every level, KPIs and active initiatives.
- **Map:** one card per top-level element with its sponsor and execution bar, holding its
  children (e.g. objectives) with code, headline KPI ("Non-interest income: 18% → 30%"),
  initiative count and health in words (healthy · watch · off track · not yet measured).
  Deeper levels are counted on the card and listed in the detail panel.
- **Selecting** any card, a pillar or an objective, opens its detail panel below and scrolls
  to it. The selection is in the URL (`/strategy?element=…`).
- **Detail panel:** owner and description; for a pillar (any element with a level below
  it), every objective under it, each with its initiatives and an **Add initiative** link;
  the KPI table (baseline, target with its label, latest actual, progress to target); and
  the initiatives delivering it: contributing ones (primary or contributor, weight, health),
  then drafts and proposals with their status (not yet in the scores). Restricted
  initiatives are counted but not listed. Each initiative opens its own page, where it is
  edited.
- **Adding** (Strategy Office and administrators), where the new item will appear: a dashed
  **+ Add objective** at the foot of each pillar card (starts under that pillar), a
  **+ Add pillar** tile after the last pillar, **Add objective** in a pillar's panel, and
  **Add initiative**, which opens Add initiative with that objective already chosen
  (`/initiatives/new?objective=…`). Level names follow the organisation's framework.
- **Review markers:** initiatives in a panel that are not yet reviewed carry an amber
  **To be reviewed** badge, both delivering and not yet started.
- **Editing and deleting:** **Edit** in the panel changes the title, code, description and
  owner. **Delete** removes an element with nothing linked to it; otherwise the server's
  reason is shown ("still has 1 KPI and 2 linked initiatives"). Draft initiatives have a
  delete button in the list; submitted ones are cancelled from their own page, keeping
  their history.

KPI values are written with their units the way people say them (`lib/format.ts`):
18 `%` → "18%", 72 `h` → "72h", 4.2 `NGN bn` → "₦4.2bn", 40 `clients` → "40 clients".

### Initiative register (`/initiatives`)

From `GET /initiatives` (chapter 13). Every filter is in the URL, so a view can be
bookmarked or shared, and the dashboard's tiles open it pre-filtered
(`/initiatives?health=RED`). Broken values in an edited link fall back to defaults.

| Control | URL | Notes |
|---|---|---|
| Tabs: Active · Pipeline (not started yet) · Closed (benefits tracking) · Cancelled | `tab` | With counts; switching tab clears the health filter |
| Search by name, ID or owner | `q` | Applied after a 300 ms pause; replaces the history entry instead of adding one per keystroke |
| Pillar (the plan's own top-level label) | `elementId` | Includes everything under the pillar |
| Department | `departmentId` | From `GET /departments` |
| Health chips: All · Delayed · At risk · On track (· Unknown when any) | `health` | Counts within the current tab; press again to clear |
| **Only those to be reviewed** (toggle, right of the chips) | `review=pending` | Keeps the tab and other filters |
| Sort: health then due date · due date · latest due · furthest behind · ID | `sort` | |
| Previous / Next, "Page 1 of 4" | `page` | Any other change returns to page 1 |

Each row: ID, initiative (links to its page) with pillar, a **To be reviewed** (amber) or
**Reviewed** (green, who and when on hover) marker, and a "Restricted" mark for sensitive
ones, owner and sponsor, due date (and a later forecast in red), execution bar
with the planned tick and "−9 pp vs plan", health (and "Overridden"), impact summary or
"% of target" or "Not yet measurable", and last update ("overdue" in red). The table scrolls
sideways on narrow screens. Loading shows skeleton rows; no matches offers **Clear filters**.

**Export to Excel** downloads exactly the current view — every page, same filters, order
and visibility (chapter 13.2.1) — with the same sign-in handling as other calls.
**Add initiative** is shown to the roles allowed to add one; afterwards the register opens
on the Pipeline tab with a confirmation ("REV-009 · … was added. It shows as to be reviewed
until the Strategy Office reviews it; its owner can plan and start it meanwhile." — or
simply "was added" when a reviewer added it).

### Add initiative (`/initiatives/new`)

One page in four numbered sections, validated with the contract's `createInitiativeSchema`
(the server's own rules), with a "What happens next" panel:

1. **Details** — title, description, business case, scope, priority (1 highest), optional
   code (suggested from the primary objective otherwise), and **Restricted**.
2. **Strategic fit** — one or more objectives (grouped under their pillar) with weights;
   one is marked **primary** (it decides the pillar and the suggested code).
3. **People** — owner (empty = the proposer, unless Strategy Office), executive sponsor
   (only people with that role are offered), benefits owner, department.
4. **Baseline and budget** — start, end and budget in the organisation's currency; locked
   at activation, changed afterwards only through a change request.

One button, **Add initiative**: it is saved as not started yet, with no approval step.
Blank optional fields are sent as "not given",
never as empty text. Errors from the server land on their fields (e.g. a code already
taken appears under Code).

**People picker** (`components/ui/people-picker.tsx`): type to search the directory
(`GET /members`) by name, email or job title; choose with mouse or keyboard (↑ ↓ Enter,
Esc); shows job title and department; can be limited to a role; clearable. Built on
Downshift's accessible combobox, and reused wherever someone is assigned.

### Initiative detail (`/initiatives/:id`)

From `GET /initiatives/:id` (chapter 13.3). The open tab is in the URL (`?tab=risks`).

- **Header:** breadcrumb, title, chips (health — "· overridden" when an override applies;
  status instead of health before activation; **To be reviewed** / **Reviewed**; priority;
  pillar; "Contributes to O2.1 · O1.1"; Restricted), **Mark as reviewed** for the Strategy
  Office, administrators and the MD/CEO while it is to be reviewed, and **Change status**
  with the moves the server allows the caller (the owner and sponsor see **Start
  delivery**).
- **Facts:** owner, sponsor, benefits owner (job titles; names on hover), baseline dates,
  budget ("₦500m · 58% spent"), last verified update; a later forecast end is flagged.
- **Notices:** the latest quarterly review's decision when more than a plain continue
  ("Q4 2026 review: speed up, priority 1", with the reason); update overdue; **not started yet** (what is needed before its owner or
  sponsor starts delivery — no approval is needed); on hold, closed or cancelled.
- **Overview:** an **Early warning** box first when the initiative is still green or amber
  but slipping ("Still amber, but slipping. Act now, before it turns red:") with each sign
  and its sentence (chapter 7.4); execution (verified vs planned with the tick, pp behind) and strategic impact
  cards; **Why this status?** — each rule's result, the calculated result and the
  management override (who, when, expiry), with **Override** / **Remove override** for
  those allowed; the milestones table (weight, baseline, forecast/actual, verified,
  contribution, evidence; total row); the **planned vs actual** chart; risks and issues;
  dependencies (blocked by / enables, linked); activity and audit trail.
- **Tabs:** Milestones & tasks · Benefits · Risks & issues · Assumptions · Dependencies ·
  Change requests.
- **Assumptions** (`?tab=assumptions`, chapter 29.8): a card per assumption, titled with
  its sentence ("Naira per US dollar stays at or below 1,600 ₦ per $") and a **Holds**,
  **Broken** or **No value yet** badge, showing the latest value and date (**Needs
  updating** when due), the escalation's severity if it breaks, the benefit at risk,
  *Broken by … on …*, the escalation's reference linking to Risks & escalations, and a
  link to the indicator. A red notice heads the tab while any is broken. **Add
  assumption**, **Change** and **Remove** appear for the owner, sponsor and Strategy
  Office; the threshold is marked when the latest value already breaks it.
- **Benefits** (`?tab=benefits`, chapter 20.5): money totals (expected, forecast, realised
  and verified, waiting for verification), then a card per benefit with its figures, a
  realised-of-expected bar, the quarter table (expected, forecast, realised) and the
  figures per reporting period (*Verified by …* or *Waiting for verification*, with
  **Verify October 2026** for the Strategy Office). **Add benefit**, **Edit** (or
  **Re-forecast** once expected amounts are locked, with a note saying so), **Record
  realised value** (period, amount with a "= ₦12.5m" preview, evidence) and **Remove**
  appear only for those allowed. The quarter table in the dialog starts at the benefit's
  first quarter or the current period. Changes also refresh Performance & benefits.
- **Actions:** lifecycle moves in a confirmation dialog that says what will happen;
  stopping or pausing delivery needs a reason; refusals (e.g. not ready to activate) are
  explained in the dialog. Health override with reason and optional expiry (default: the
  longest the organisation allows). Results update the page at once and refresh lists.

The chart is drawn as SVG with a written summary ("verified progress was 60% against 66%
planned") and the figures as a table for screen readers. A restricted initiative the
person may not see shows "This initiative cannot be shown" — the same as one that does not
exist.

**Editing** — every control appears only if the server's `can` says it will work:

- **Edit details** shows just the fields this person may change now (an owner sees the
  narrative, forecast end and spend; the sponsor also title, priority, department and
  benefits owner; the Strategy Office also owner, sponsor and Restricted; baseline dates and
  budget only before activation). Only fields actually changed are sent; the people pickers
  show the current assignee before any search.
- **Change** next to "Contributes to" (Strategy Office) relinks objectives and weights with
  the same editor as the propose page.
- **Milestones:** **Add milestone**, **Edit** and **Remove** while the plan is open; after
  activation only the title and forecast date can change here (the rest needs a change
  request).
- **Tasks** (Milestones & tasks tab): add with assignee (members, or someone invited, who
  is emailed) and due date, change status in place (To do · In progress · Done · Blocked),
  remove. An invited assignee shows as "Name · invited, not joined yet".

- **Dependencies:** **Add dependency** (the initiative it waits on — chosen with the
  initiative picker, which never offers the initiative itself or one already linked — what
  is needed, need-by date, status, critical path); on each "waits on" row, change status
  (On track · At risk · Blocked · Resolved) or remove it.
- **Request change** (active initiatives, for its owner, sponsor and the Strategy Office):
  choose dates and milestones, budget or scope; values start as today's baseline and only
  what changes is sent, with a justification (20+ characters) and an optional decision
  date. As values change (0.4 s after typing stops) the dialog asks the server who would
  approve under the decision rights and shows it with the reason: "Goes to the MD/CEO:
  Ngozi Eze — The end date moves 45 days later, more than the sponsor's 30 days" (chapter
  7.7). Afterwards the Change requests tab opens with a confirmation.
- **Change requests** tab: each request in plain words ("Budget: ₦500m → ₦550m",
  "Commercial launch due: 31 Jan 2027"), its justification, who is deciding or decided,
  where it went and why ("Goes to the Board: …"), and **Withdraw** for a pending request (its requester or the Strategy Office).

**Pickers.** `SearchPicker` (`components/ui/search-picker.tsx`) is the one accessible
search-and-choose control (Downshift combobox); `PeoplePicker` and `InitiativePicker` are
thin wrappers that run the search.

**Documents**, **Updates** and **Escalate** arrive with their backend slices.

### My work (`/my-work`)

From `GET /me/work`, first under **My work** in the sidebar: **Initiatives you own** (code,
title, status, due date, each linking to its page) and **Your tasks** (soonest due first,
with the initiative and milestone, and a status picker; done tasks drop off), the projects
they own, their project tasks, **Action items from meetings** (with the meeting they came
from and a status picker) and **Meetings** they chair, scheduled or attend, from two weeks
ago on. People who joined to take on work land here. Nothing yet → "Nothing has been given to you yet".

At the foot, **Email reminders** (`#email`, linked from every reminder email): **Email me
reminders** turns their own weekly and due-soon emails on or off at once
(`PUT /me/email-preferences`).

People pickers (`PeoplePicker` with `includeInvited`; owner on **Add initiative** and
**Edit details**, task assignee) list members first, then people invited who have not
joined yet ("Invited, not joined yet"). The picker value for them is
`invitation:<id>`; `lib/assignee.ts` turns it into the two API fields. Owners-to-be show as
"Name · invited, not joined yet" on the initiative page, the register and the Plan page.
The invite forms (set-up's team step, Administration) take an optional **Name** for this.

### Monthly progress update (`/my-updates`)

From `GET /my-updates` and `GET`/`PUT /periods/:periodId/updates/:initiativeId`
(chapter 14). The open update is in the URL (`?initiative=…`).

- **Header:** the cycle and its deadline in the organisation's time zone ("October 2026
  cycle · due Sat 17 Oct, 5:00 pm").
- **Cards:** one per initiative the person owes an update for (code, status — e.g.
  "Draft 16 Oct" — and due date, overdue or "Needs your changes"), plus **Submitted this
  cycle**. The first update needing action opens by default.
- **1 · Milestone progress:** weight, last verified and this month's claim per milestone
  (completed milestones locked at 100%), evidence ("1 file uploaded", "Upload required",
  "Not required"); calculated completion, planned today, variance and the calculated
  health from the last save.
- **Evidence** per milestone: this period's files (select one to download), **Upload**
  (PDF, images, Office files, CSV or text; the server checks type and content) and
  **Remove** until the Strategy Office has reviewed it. Uploading refreshes the counts and
  the checklist at once, and keeps whatever has been typed but not yet saved.
- **2 · Commentary:** progress this period, variance explanation, recovery action (required
  when more than the organisation's Green threshold behind — a warning says so), planned
  for next period.
- **3 · Risks, issues & support needed:** open items, **Add risk or issue**, and "I need a
  management decision to proceed" (adds it to Decisions required).
- **Before you submit:** the checklist, live as the owner types. It runs the **same code the
  server runs** (`evaluateUpdate` in `@sims/contracts`), with the organisation's threshold
  returned in the form, so the screen and the server can never disagree.
- **Save draft** at any time; **Submit for review** once the checklist is complete,
  including evidence for every claim above last month's verified figure. A
  warning appears before leaving the page with unsaved changes.
- **States:** submitted (read-only, waiting for verification), challenged (the challenge
  shown, editable again), verified (waiting for the sponsor), approved, period locked.

The **Conversation** panel (shared with the review screen) shows the challenges and comments
on the update, and lets the owner reply.

### Update reviews (`/reviews`)

The **To review** tab of Monthly updates (under My work), for the Strategy Office,
administrators, executive sponsors and the MD/CEO. The stage and the open update are in the URL (`?stage=…&initiative=…`).

- **Stages:** To verify · Waiting for sponsor (shown to sponsors as "Waiting for you") ·
  Challenged · Approved · All, each with its count. The Strategy Office lands on To verify,
  sponsors on what waits for them. Sponsors see only initiatives they sponsor (or own).
- **Queue:** initiative, owner, status, claimed (red when below plan), planned, verified,
  missing evidence and when it was submitted, oldest first; **Review** opens it below.
- **Review panel:** the owner's claims beside the last verified figures and the evidence
  files (select one to download; "Missing" where it is needed and absent);
  the owner's commentary, management-decision flag and open risks; the conversation.
  - **Strategy Office:** enters verified completion per milestone (starts at the claim;
    the verified completion recalculates live) and **Verifies**, or **Challenges** with a
    comment (10+ characters) that sends it back to the owner.
  - **Sponsor:** **Confirm and approve** a verified update, or challenge it.
  - An optional note is recorded with verify and approve. Every button follows the
    server's `can` for this person and this update.

### KPIs & benefits realisation (`/performance`)

"Performance & benefits" in the sidebar, for everyone. The year is in the URL (`?year=2025`);
the period picker lists the plan's years, the current one as "FY2026 YTD".

- **Headline figures:** benefits expected in the year (approved business cases), realised to
  date with the % of the year-to-date expectation, KPIs on trajectory ("9 / 18", with the
  number off trajectory), and how many delivered initiatives need a benefits review.
- **Expected vs realised benefits:** bars per quarter in millions of the organisation's
  currency: expected (grey), realised (ochre), and the re-forecast as a dashed outline for
  the quarter still running. The sentence under it is worked out from the quarters that have
  ended: "Realisation is falling behind from Q3: 57% … against 87% in Q1" when the capture
  rate drops by 10 points or more. Screen readers get the summary and a table of the figures.
- **Delivered, but not creating value** (highlighted): closed or on-plan initiatives whose
  impact is below the organisation's threshold, with delivery %, the impact summary and a
  link to review the business case. (The "Request benefits review" workflow is slice 9b.)
- **Strategic KPI scorecard:** KPI, pillar, baseline, the year's target, latest verified
  reading, a trend line of the last six readings (described in words for screen readers)
  and the trajectory badge. Once any KPI is compared with an indicator, an **Against the
  market** column shows **Ahead**, **Behind** or **Level** and the gap (chapter 29.9).
- **After inflation:** with an inflation measure chosen, *Value captured* adds the year's
  realised value in the prices of the plan's start, how far prices are up and the share
  of what was expected by now. The initiative's Benefits tab adds the same line.
- **Record KPI actuals** appears for the Strategy Office and KPI owners.

### Market indicators (`/indicators`, `/indicators/$id`, `/indicators/bulk`)

Under Command, after Performance & benefits (chapter 29). Indicators are grouped by kind
(Economy, Sector, Competitors, Other). Each row shows the latest value with its date, the
change since the one before (signed; percentage points for a percentage, with the words
for screen readers) and **Needs updating** when a new value is due. **Watching** and
**Archived** switch between live and archived indicators. The Strategy Office sees **Add
indicator**, **Upload values** and **Add the usual indicators** (also offered when the list
is empty), and **Fetch latest values** once any indicator has an automatic source: it
reads every feed and says how many new values came, naming any source that did not
answer. Rows with a feed say **Fetched automatically**.

An indicator's page shows the latest value, the change, how often it is published, and
its source as a link. A line chart shows the values over time: one line in the primary
colour, the latest point ringed, rates drawn on their own range (not from zero) so a move
of a few points shows, and a readout of the nearest point on hover. The chart is named
for screen readers with the latest and earliest values, and the **Values** table beneath
carries every figure with who recorded it. The Strategy Office records a value (date,
value, note); choosing a date already recorded says the value there will be replaced, and
the button reads **Correct it**. They can also remove a value, change details, archive or
restore the indicator, and delete one that has no values. On a `%` indicator they can
**Use for inflation** (shown as **Inflation measure** on the list and the page). **KPIs
compared with it** lists each KPI's latest reading, gap and Ahead/Behind, with **Compare
a KPI** and **Stop comparing** for the Strategy Office. **Initiatives that depend on
it** lists the initiatives whose assumptions rest on the indicator, each with its
assumption and state, linking to the initiative's Assumptions tab.

With an automatic source, the page also shows **Fetched automatically** (what the feed
gives, when it was last checked) and, for the Strategy Office, **Fetch latest values**,
which says what came in ("Added 3 new values. The latest is 1,398.0854 ₦ per $ for 22 Dec
2026.") or why nothing could be read. A failed last fetch shows as a warning until one
works. The Values table shows the newest 30 with **Show all n values**; a fetched value's
*Recorded by* reads **SIMS**. The add and change dialog has **Fetch values automatically
from**, which fills in the unit, source and link (chapter 29.10).

**Upload values** follows the other uploads: download the template, upload it, check
every row, then add.

### Record KPI actuals (`/performance/actuals`)

One reporting period's readings; the period is in the URL (`?period=…`) and defaults to the
cycle in progress.

- The Strategy Office sees every KPI; an owner sees only the KPIs they own.
- Each row shows the pillar, owner, the previous verified reading, the target due and the
  status (not recorded · awaiting verification · verified). Readings and notes are typed in
  place; **Save n readings** sends only the rows that changed. Entries are checked first
  ("Enter a number, like 23.5"; a saved reading cannot be cleared) and errors are tied to
  their inputs.
- The Strategy Office verifies an owner's reading per row or with **Verify all**; verifying
  waits until unsaved changes are saved.
- A locked period is read-only, with a note saying so.
- After saving or verifying, the page shows the server's new sheet at once and refreshes the
  scorecard, dashboard and strategy map, whose figures may have moved.

### Escalation centre (`/risks`)

"Risks & escalations" in the sidebar, for everyone. The ladder level, the heatmap cell and
the open escalation are in the URL (`?level=2`, `?likelihood=3&impact=4`,
`?escalation=…`), so any view can be shared.

- **Escalation ladder:** the organisation's own levels with their open counts and timing.
  Selecting a level filters the open escalations; the level critical items start at is
  tinted when it has items.
- **Portfolio risk heatmap:** open risks on the 5×5 grid (impact up, likelihood across),
  coloured on the same bands as risk severity. Every cell is a button named with its
  position, band and count; selecting one lists its risks underneath, each with its
  escalation or an **Escalate** button.
- **Open escalations,** oldest first: level, the problem and its kind (issue · critical,
  resource conflict, update overdue…), initiative, age (amber from 7 days, red from 14) and
  who must decide. **Open** shows the escalation underneath: severity, level and decider,
  how long it has waited, when it will move up on its own (or "only by decision"), the
  description and the full history.
- **Actions** follow the server's `can`: **Escalate to {next level}**, **Resolve**, **Move
  down to {previous level}**, **Withdraw**, each asking for a reason or resolution
  (10+ characters).
- **Raise escalation** (header, or **Escalate** on a risk): initiative, what is blocking
  execution, severity (critical items go straight to the MD/CEO level), kind and details.
  The Strategy Office may leave the initiative empty for a portfolio-level problem.
- **Log risk or issue:** the same dialog as on the update form, with an initiative picker.
- **Blocked dependencies** (waiting on / at risk on, since when or needed by) and the
  **decision log** (latest outcomes) complete the page.
- Logging and raising are offered to owners, sponsors and the Strategy Office; the server
  checks each initiative.

### Board pack builder (`/reports`)

"Reports" in the sidebar, for the Strategy Office, administrators, the MD/CEO, sponsors, the
Board and internal audit. The Strategy Office sees the builder; everyone else sees the issued
packs only (Board members: the Board's packs).

- **1 · Choose a template:** monthly management report, quarterly Board pack, pillar deep
  dive (radio cards; the selected one shows its page count). Choosing one resets the
  audience and sections to the template's defaults.
- **2 · Snapshot & audience:** locked cycles only ("Q3 2026 · locked 8 Oct"), the audience
  (Board or EXCO) and, for a deep dive, the pillar. For the Board, a note says how many
  sensitive initiatives are summarised at pillar level.
- **3 · Sections:** the template's sections with their page counts. The server is asked for
  every offered section once, so ticking and unticking needs no new request.
- **Preview:** the same pages the files will print (cover, then each section, long lists
  over several pages), one at a time with **Previous page** / **Next page** and "Page 2 of
  8". The executive narrative appears in it as it is typed.
- **4 · Format:** PDF, PowerPoint and Excel data appendix as toggle buttons; **Generate pack**
  queues it and says so.
- **Issued packs:** newest first, with "Issued 22 Jul · PDF, PPTX · v1.1", a **Download**
  button per ready format, Queued / Generating… / Failed (with the reason) badges, and
  **Regenerate** / **Try again** for the Strategy Office. While any pack is being generated
  the list refreshes every 3 seconds.
- Rows per page come from the contract (`PACK_ROWS_PER_PAGE`), shared with the server's
  estimates and renderers, so the preview always paginates like the files.

### Projects (`/projects`, `/projects/$id`, `/projects/$id/bulk`, `/projects/$id/budget-bulk`)

"Project Management Office" in the sidebar, for everyone (chapter 26); the page is titled Project Management Office (PMO). The list opens with four tiles
(running, delayed, overdue tasks, completed) and a card per project: code, name, stage,
health, a progress bar, owner, end date, tasks done and overdue, the next key
milestone, the share of the budget used and requests waiting for approval. The Strategy Office, and the roles it allows in Administration → PMO, have a
**New project** button (name, what it delivers, owner, including people invited, sponsor,
dates; left empty, someone other than the Strategy Office owns it themselves). The
project header shows who created it.

A project page opens with a navy header: stage, health, owner, sponsor, dates, tasks and
progress, with **Bulk upload**, **Edit** and **Delete** for those allowed. Below, a card per
workstream shows its lead, progress and tasks; key milestones carry a gold flag and
overdue dates are red. Status menus appear for whoever may change a task; edit buttons
only for those who manage it. **Bulk upload** follows the plan's bulk set-up: download the
template, upload, check the rows, add.

Below the workstreams, **Meetings** lists the meetings about the project that the viewer
is part of, with **Schedule a meeting** (the project already chosen). See Meetings below.

Then **Budget & resources** shows five tiles (budgeted, spent, committed,
remaining, waiting for approval), a bar for the budget used, a table of budget lines
(remaining in red when over) and the resources requested, each with its status. The owner
and the Strategy Office see **Add budget line** and **Upload budget sheet**; whoever may
request sees **Request a resource**. The Strategy Office has **Decide** (approve or decline
with a note) on waiting requests; the requester has **Mark secured** once approved.

### Your designation (account menu)

The account menu at the foot of the sidebar has the **Appearance** choice (18.3) and shows the person's designation under their
email, and **Your designation** opens a dialog to change it (`PUT /me/designation`). The
invitation page asks for it too, pre-filled with the inviter's. It shows beside names on
action items, project tasks and attendee lists.

### Change password (account menu)

**Change password** opens a dialog with the current password, the new one and the new one
again. Too short, the same as the current one, or not typed the same twice is shown on its
field before anything is sent; a wrong current password comes back on its field from the
server. On success the dialog says this device stays signed in, every other device was
signed out, and a confirmation email is on its way. A hidden username field lets password
managers save the new password against the right email.

### Meetings (`/meetings`, `/meetings/$id`, `/meetings/bulk`)

"Meeting Management Office" in the sidebar under My work, for everyone (chapter 27); the page is titled Meeting Management Office (MMO).

**The list** (`/meetings`) shows the meetings the caller is part of:

- **Coming up**, soonest first;
- **Held, past and cancelled**, latest first.

Each row shows:

- the date, times and place;
- who chairs it ("you chair it" when it is the caller);
- the project code, if any;
- attendees, open action items, whether minutes exist, and the status.

**Schedule a meeting** asks for:

- name, date, times and place;
- chair (the caller if left empty);
- **About a project**: optional, listing the open projects the caller can see;
- attendees, picked one by one from people in SIMS;
- agenda.

For the Strategy Office and administrators, a switch above the list shows **All
meetings**: the register of every meeting, with who chairs and scheduled it, overdue
action items in red, whether minutes were recorded and a **Confidential** badge.
Confidential meetings are listed but do not open.

**Schedule a meeting** also has a **Confidential** tick.

**Upload meetings sheet** opens `/meetings/bulk`: download the template, upload it, check
the rows, then add them.

**A meeting page** (`/meetings/$id`) opens with a navy header:

- the status and the project it is about (a link only if the caller can open it);
- when, where, chair and who scheduled it;
- for whoever runs it: a status menu, **Edit** and **Delete**. The delete confirmation says
  how many action items go with it.

Below the header:

- the agenda;
- **Minutes**: a text box with **Save minutes**, the files with download and remove, and
  **Upload minutes file**;
- a note when the Strategy Office reads it from the register;
- **Action items**: each with its holder and their designation ("Kemi Ade, Head, HR"),
  due date (overdue in red) and notes. The status
  menu is shown to the holder and to whoever runs the meeting. **Add action item** and
  remove are for whoever runs it.
- **Attendees**: **Change**, and once the meeting is held a "came" tick per person.

### Administration (`/admin`)

"Administration" in the sidebar, for the Strategy Office, administrators, the MD/CEO and
internal audit. The open section is in the URL
(`?section=organisation|reminders|projects|rules|escalation|cycle|rights|versions|people|departments|audit`). Each
person sees only the sections their roles allow; a section they cannot open falls back to
the rules (or their first section). For the Strategy Office and administrators, the menu
starts with a **Strategy set-up** link (pillars, objectives, KPIs, vision), which reopens
the set-up wizard's strategy steps:

| Section | Who sees it |
|---|---|
| Organisation, the four rules sections | Strategy Office, administrators, MD/CEO |
| Reminder emails | Strategy Office, administrators |
| PMO (who can create projects) | Strategy Office, administrators |
| Users & roles, Departments | Strategy Office, administrators (who may invite) |
| Audit log | Administrators, Strategy Office, internal audit |

**Reminder emails** (chapter 25): **Send reminder emails** on or off; **Weekly email on**
(day), **At** (hour, in the organisation's time zone; daily reminders go out at the same
hour) and **Due soon** (Off, 1–14 days ahead), and, under **Overdue project tasks and action
items**, **Tell those running the work** (Never, after 1–14 days overdue) and **Tell the
Strategy Office** (Never, after 5–60 days overdue), with what each sends; **Save reminder
settings** sends only what changed. **Send now** says when daily and weekly reminders last
went out and offers **Send this week's emails now** and **Send today's reminders now**,
answering "Sent 12 emails." or "Nothing new to send…".

**Rules.** Above the rules sections, a badge shows the rules in force ("Ruleset v4 ·
approved 12 Jan 2026").

- **One draft across sections.** Edits in any section build a single proposal, a copy of
  the live rules. It is validated with the shared ruleset schema as it changes, so errors
  (e.g. "The Amber limit must be greater than the Green limit") appear next to the field
  before anything is sent.
- **RAG & health rules:** the Green/Amber/Red band and two sliders (with the live values),
  the four health modifiers (the blocked-dependency one with its days and critical-path
  option), override expiry and who can override, and the impact and KPI thresholds.
- **Escalation rules:** each level's name, description, who decides (initiative owner,
  sponsor or a role) and its days, or "by decision only". Add and remove levels (1 to
  10). Choose where critical items start.
- **Reporting cycles:** cadence, the three stage windows (working days), report day and
  reminder days.
- **Decision rights** (`?section=rights`): who approves a change to an initiative in
  delivery (chapter 7.7). Budget: a % of the baseline and an amount for the sponsor and for
  the MD/CEO (an empty field means no limit); dates: days later for each; scope: who
  approves. Each card ends with the rule in a sentence ("Sponsor up to 10%; MD/CEO up to
  25%, Board above"). Changes join the same proposal as the other rules.
- **Rule versions:** every version with its status, reason, changes, who proposed and
  approved it, and when it took effect.
- **Proposed changes** (appears once something differs): the changes in plain words, the
  **impact preview** on today's portfolio (live vs proposed counts, the initiatives that
  would change status, KPI trajectory changes, low-value work; refreshed 0.4 s after edits
  settle), a required reason, **Propose for approval** and **Discard changes**.
- **While a proposal waits**, editing is locked and a banner shows it, with **Withdraw
  proposal**. The MD/CEO sees everything read-only and approves in Decisions required. A newly
  approved version starts a fresh draft.
- Number fields keep their own text, so they can be cleared and retyped.

**Organisation.** Name, workspace address (fixed), country, currency (every ISO code, with
its name), time zone (every IANA zone), financial year start month and the four terms
(what KPIs, initiatives, milestones and tasks are called). Only a system administrator
edits; everyone else sees the form disabled with a note. **Save settings** sends only what
changed; server field errors appear on their fields.

**Users & roles.** Active, Invited and Deactivated, with counts; search by name, email or
job title; 25 per page. Each person shows email, job title, department and manager, role
badges, when they joined and what they are accountable for ("owns 3 live initiatives; has
2 decisions waiting").
- **Edit** (shown only where the server allows): roles as checkboxes, job title,
  department and manager. The system administrator role is locked unless you are one. A
  role change says it applies from the member's next session refresh.
- **Deactivate** opens a confirmation listing their responsibilities, asking to hand them
  over first. Refusals (the last administrator, yourself) are shown in the dialog.
  **Reactivate** restores access with the same roles.
- **Reset password** (active members other than yourself, where the server allows) asks
  to confirm, then emails them a link to choose a new password, working once for 24 hours.
  Their password stays the same until they use it. A link sent less than a minute ago is
  refused in the dialog.
- **Invite someone:** work email, roles, job title and department. If the email could not
  be sent, a warning says so (the invitation exists; resend it later).
- **Invitations waiting** lists pending and expired invitations with **Resend** (a new
  link) and **Revoke**.

**Departments.** A tree (sub-departments indented under their parent) with code and active
members. **Add department** and **Edit** take a name, optional code and "Sits inside"; a
department and those beneath it are never offered as its own parent. A taken name shows on
the name field. **Delete** confirms, and explains what is left if the department is in use.

**Audit log.** Newest first, 50 per page: when (organisation time), who (or "System"),
what (label and record type), and **Show values** with the before and after values.
Filter by action, record type and a date range; **Clear filters**.
