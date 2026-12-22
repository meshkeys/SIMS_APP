# 29. Market indicators

**Market indicators** (in the sidebar under Command) are what the organisation watches
outside itself: the economy, its sector and its competitors (ADR-056). Each indicator has
its values by date, so everyone can see the latest figure, how it has moved and whether a
new one is due.

This is the first half of connecting the plan to the market. In the second half (slice
51b), initiatives state the assumptions they depend on ("the naira stays below ₦1,600 to
the dollar") against these indicators. When a new value breaks an assumption, the owner
and sponsor are alerted and a decision is asked for.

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

Every change is in the audit log: `INDICATOR_CREATED`, `_UPDATED`, `_ARCHIVED`,
`_RESTORED`, `_DELETED`, `INDICATOR_VALUE_RECORDED`, `_CORRECTED`, `_REMOVED`,
`INDICATORS_STARTER_ADDED` and `INDICATOR_VALUES_IMPORTED`.

## 29.8 Later

- Values fetched automatically from free sources (Central Bank of Nigeria, National
  Bureau of Statistics, World Bank, IMF) once it is clear which indicators matter most.
  Until then, typed or uploaded values are reliable and cost nothing.
- Assumptions on initiatives against these indicators, raising alerts and decisions
  (slice 51b).
