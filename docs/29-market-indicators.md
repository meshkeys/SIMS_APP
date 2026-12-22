# 29. Market indicators

**Market indicators** (in the sidebar under Command) are what the organisation watches
outside itself: the economy, its sector and its competitors (ADR-056). Each indicator has
its values by date, so everyone can see the latest figure, how it has moved and whether a
new one is due.

Initiatives state the **assumptions** they depend on against these indicators ("the naira
stays at or below 1,600 ₦ per $", section 29.8). When a new value breaks one, the owner
and sponsor are alerted and an escalation asks for a decision (ADR-057). One annual
inflation rate shows realised benefits **after inflation**, and KPIs can be **compared
with the sector or competitors** (section 29.9, ADR-058).

## 29.1 Who does what

| Who | Can |
|---|---|
| Everyone in the organisation | See every indicator, its values and trend |
| Strategy Office and administrators | Add, change, archive and delete indicators; record, correct and remove values; upload values from a sheet; add the starter set |

## 29.2 An indicator

| Field | Meaning |
|---|---|
| Name | Unique in the organisation, whatever the capitals, e.g. "Headline inflation (year on year)" |
| Kind | Economy, Sector, Competitors or Other |
| Unit | How values read: `%`, `₦ per $`, `$ per barrel`, `million users` |
| Published | Daily, weekly, monthly, quarterly, yearly, or when it changes (a policy rate) |
| Source and web address | Who publishes it, so others can check the figures |
| Why it matters | Which plans depend on it, and how to read it |

**Archived** indicators keep their values but leave the list; they can be watched again.
An indicator can be **deleted** only while it has no values (`409 INDICATOR_HAS_VALUES`),
so recorded history is never lost by mistake.

## 29.3 Values

- One value per indicator per **date the value is for**: the day for daily figures, the
  last day of the month for monthly ones (30 Nov for November inflation), the last day of
  the quarter for quarterly ones, and the day of the decision for a policy rate.
- Recording a date again **corrects** its value; the audit log keeps what it was
  (`INDICATOR_VALUE_CORRECTED`). Dates in the future are refused. Values keep up to six
  decimal places and may be negative (a fall in GDP).
- Each value shows who recorded it and when, with an optional note on where it came from.
- **Change** is the latest value minus the one before. For a percentage it is shown in
  percentage points ("−0.4 pts"), not as a percentage of a percentage.

## 29.4 Needs updating

An indicator **needs updating** when its latest value is older than its publishing
schedule allows, counted from the date the value is for. The allowances cover the delay
between a period ending and its figure coming out:

| Published | A new value is due after |
|---|---|
| Daily | 7 days (weekends and holidays) |
| Weekly | 21 days |
| Monthly | 62 days (a month's inflation comes out two to four weeks after the month) |
| Quarterly | 160 days (GDP comes out about two months after the quarter) |
| Yearly | 450 days |
| When it changes | Never: a policy rate stays until the next decision |

An indicator with no value yet needs one, unless it changes only when announced.
"Today" is in the organisation's time zone. Archived indicators are never flagged.

## 29.5 The starter set

**Add the usual indicators** adds, with **no values**, the indicators most plans in
Nigeria depend on. Ones already there by name are left alone, so it can be pressed again
safely. SIMS never fills in figures: the Strategy Office records them from the source.

| Indicator | Unit | Published | Source |
|---|---|---|---|
| Exchange rate, naira per US dollar (official market) | ₦ per $ | Daily | Central Bank of Nigeria |
| Headline inflation (year on year) | % | Monthly | National Bureau of Statistics |
| Food inflation (year on year) | % | Monthly | National Bureau of Statistics |
| Monetary Policy Rate | % | When it changes | Central Bank of Nigeria |
| Real GDP growth (year on year) | % | Quarterly | National Bureau of Statistics |
| Brent crude oil price | $ per barrel | Daily | U.S. Energy Information Administration |
| US federal funds rate (upper bound) | % | When it changes | US Federal Reserve |

Sector figures (e.g. banking sector deposit growth) and competitors' published results
(from their quarterly reports on the Nigerian Exchange) are added by hand, as Sector or
Competitors.

## 29.6 Uploading values

**Upload values** works like the other uploads (chapters 12.8, 26.4, 27.5):

1. Download the template. Its **Indicator values** sheet has the columns *Indicator*,
   *Date the value is for*, *Value* and *Note*, with the indicators in a drop-down. The
   first sheet explains which date to use and lists each indicator's unit and source.
2. Upload it. Every row is checked and shown: will be added, already recorded, or a
   problem in words (an unknown indicator, an unreadable date, a date in the future, a
   value that is not a number, the same indicator and date twice).
3. Nothing is added until every row is right; then everything is added at once.

Values are read the ways people write them: `34.6`, `34.6%`, `1,520.50`, `₦1,480`, `-0.4`.
A value already recorded for the same date is skipped if it is the same, and is a problem
if it differs: corrections are made one at a time on the indicator's page, so they are
deliberate and audited.

## 29.7 API

| Method & path | Who | Purpose |
|---|---|---|
| `GET /api/v1/indicators` | any member | Indicators with latest and previous value, change, needs updating; `?archived=true` for archived ones |
| `POST /api/v1/indicators` | Strategy Office, Admin | Add one (`409 INDICATOR_NAME_TAKEN` names `name`) |
| `POST /api/v1/indicators/starter-set` | Strategy Office, Admin | Add the starter set; answers how many were added |
| `GET /api/v1/indicators/:id` | any member | One indicator with every value, newest first |
| `PATCH /api/v1/indicators/:id` | Strategy Office, Admin | Change details; `archived: true/false` |
| `DELETE /api/v1/indicators/:id` | Strategy Office, Admin | Only while it has no values |
| `PUT /api/v1/indicators/:id/values` | Strategy Office, Admin | Record or correct the value for a date |
| `DELETE /api/v1/indicator-values/:id` | Strategy Office, Admin | Remove a value recorded by mistake |
| `GET /api/v1/indicators/import/template` | Strategy Office, Admin | The values template (Excel) |
| `POST /api/v1/indicators/import/preview` · `/import` | Strategy Office, Admin | Check, then add, a filled-in sheet |
| `GET /api/v1/initiatives/:id/assumptions` | anyone who can see the initiative | Its assumptions with the latest value, state and escalation; `can.add` |
| `POST /api/v1/initiatives/:id/assumptions` | owner, sponsor, Strategy Office | State one (`400` naming `threshold` if already broken) |
| `PATCH /api/v1/assumptions/:id` | owner, sponsor, Strategy Office | Change it; checked again at once |
| `DELETE /api/v1/assumptions/:id` | owner, sponsor, Strategy Office | Remove it; its escalation stays |

An indicator's detail also lists `dependents`: the running initiatives, among those the
viewer may see, whose assumptions rest on it.

Every change is in the audit log: `INDICATOR_CREATED`, `_UPDATED`, `_ARCHIVED`,
`_RESTORED`, `_DELETED`, `INDICATOR_VALUE_RECORDED`, `_CORRECTED`, `_REMOVED`,
`INDICATORS_STARTER_ADDED` and `INDICATOR_VALUES_IMPORTED`. Assumptions add
`ASSUMPTION_ADDED`, `_UPDATED`, `_REMOVED`, `_BROKEN` and `_HOLDS_AGAIN` (on the
initiative), and the escalation's own `ESCALATION_RAISED`.

## 29.8 Assumptions on initiatives

An initiative's **Assumptions** tab says what it depends on outside the company, each
against one indicator:

| Part | Meaning |
|---|---|
| Indicator | One being watched (not archived) |
| It stays | **At or below** or **at or above** the threshold; the threshold itself still holds |
| Threshold | In the indicator's unit |
| If it breaks | The escalation's severity (Critical, High, Medium, Low; High unless chosen), which decides where it starts on the ladder (chapter 7.2) |
| Benefit at risk | Optional, in the organisation's currency |
| Why it matters | Optional, in the owner's words: "Imported servers are priced in dollars" |

The initiative's **owner, sponsor and the Strategy Office** add, change and remove them;
everyone who can see the initiative sees them. A closed or cancelled initiative no longer
depends on anything: its assumptions are not checked and cannot be changed.

**Checking.** Each assumption is in one of three states: **Holds**, **Broken** or **No
value yet**, against the indicator's **latest** value (by date). It is checked whenever a
value of its indicator is recorded, corrected, removed or uploaded, and whenever the
assumption itself changes. All of this happens in the same transaction as the change, so
an undone change raises nothing.

- An assumption the latest value **already breaks** cannot be stated: the form names the
  threshold and the value that breaks it. State what the initiative depends on from here.
- When it **breaks**, the owner and sponsor are alerted (chapter 28), with the value and
  date, and SIMS raises an **escalation** (source *Broken assumption*, raised by SIMS
  rather than a person). Its description names the value, why it matters, the benefit at
  risk, and asks for a decision: go on as planned, change course or pause, and change the
  assumption if the plan changes. If the assumption's earlier escalation is still open, it
  is used again rather than opening a second one.
- While it stays broken, further values raise nothing new.
- When it **holds again**, the owner and sponsor are told. The escalation stays open: a
  recovery is no decision, and whoever must decide closes it.
- Whoever made the change is not alerted about it, as with every alert.

The indicator's page lists **Initiatives that depend on it**, with each one's assumption
and state, linking to its Assumptions tab.

## 29.9 After inflation, and against the market

**The inflation measure.** On an indicator measured in `%` (an annual, year-on-year rate
such as headline inflation), the Strategy Office presses **Use for inflation**. One
indicator per organisation is the measure: marking another moves it, and archiving it
stops it. Other units are refused on `usedForInflation` ("Use an annual inflation rate,
in %"). The list and the indicator's page show **Inflation measure**.

**Realised benefits after inflation.** Expected benefits were agreed when the plan was
made, so SIMS shows verified money realised later **in the prices of the plan's start**
as well as in money of the day:

- Prices are built month by month from the plan's start: each month ending after the
  start compounds one twelfth of the annual rate in force at the month's end (the latest
  value dated on or before it; before the first value, the first value). Twelve months
  at 24% a year make prices 24% higher.
- Each realised amount is divided by how far prices had risen by the end of its
  reporting period. With the demo plan starting on 1 Jan 2024 and inflation at 24%,
  ₦520m realised in Q1 2026 is worth about ₦321m in January 2024 prices.
- **Performance & benefits** adds a line under *Value captured*: the year's realised
  value after inflation, how far prices are up since the plan began, and the share of what
  was expected by now. The initiative's **Benefits** tab adds the same for everything it
  has realised.
- Without a measure, or a measure with no values, nothing changes. Non-money benefits and
  KPIs are not adjusted.

**KPIs against the sector or competitors.** On an indicator's page, **KPIs compared with
it** lists the KPIs compared with it and, for the Strategy Office, **Compare a KPI**
(KPIs of the current plan in the same unit) and **Stop comparing**.

- A KPI is compared at the date of its latest verified reading: the indicator's value on
  or before that date. The **gap** is the KPI minus the indicator, in their shared unit
  (percentage points for `%`).
- **Ahead**, **Behind** or **Level** follow the KPI's direction (higher or lower is
  better). A KPI kept within a range shows the gap only.
- The **Strategic KPI scorecard** gains an **Against the market** column once any KPI is
  compared: the badge and "+2 pts against Banking sector non-interest income share".
- The API is `PATCH /api/v1/kpis/:id` with `benchmarkIndicatorId` (or `null`); an
  indicator in another unit is refused on `benchmarkIndicatorId` ("Choose an indicator
  measured in %, like this KPI"). `PATCH /api/v1/indicators/:id` takes `usedForInflation`.
  `IndicatorDetail.comparedKpis`, `ScorecardRow.benchmark`, `Performance.benefits.real`
  and `InitiativeBenefits.real` carry the figures.

## 29.10 Later

- Values fetched automatically from free sources (Central Bank of Nigeria, National
  Bureau of Statistics, World Bank, IMF) once it is clear which indicators matter most.
  Until then, typed or uploaded values are reliable and cost nothing.
- KPIs measured in money after inflation, and a price index (rather than an annual rate)
  as the inflation measure.
