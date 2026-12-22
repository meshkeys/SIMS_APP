# 20. Performance, KPI actuals and benefits API

The strategic impact lens: *completion is not success*. These endpoints record what each KPI
actually measured every reporting period, judge whether it is on trajectory, and show whether
delivered work is creating the value it promised (wireframe page 6, "KPIs & benefits
realisation").

## 20.1 Endpoints

| Method & path | Who | Purpose |
|---|---|---|
| `GET /api/v1/periods/:periodId/kpi-actuals` | any member | The period's KPI sheet: every KPI with this period's reading |
| `PUT /api/v1/periods/:periodId/kpi-actuals` | KPI owners (their own), Strategy Office (any) | Record readings |
| `POST /api/v1/periods/:periodId/kpi-actuals/verify` | Strategy Office, System Admin | Verify readings owners recorded |
| `GET /api/v1/performance?year=` | any member | Benefits by quarter, trajectory counts, scorecard, low-value work |
| `GET /api/v1/initiatives/:id/benefits` | anyone who may see the initiative | Its benefits: profile by quarter, re-forecasts, realised per period, what the caller may do (20.5) |
| `POST /api/v1/initiatives/:id/benefits` | Strategy Office; owner, sponsor, benefits owner before delivery | Add a benefit |
| `PATCH /api/v1/benefits/:id` | the same, and re-forecasts during delivery | Change a benefit, or re-forecast it |
| `DELETE /api/v1/benefits/:id` | the same, before anything counts; Strategy Office always | Remove a benefit |
| `PUT /api/v1/benefits/:id/actuals` | Strategy Office; owner, sponsor, benefits owner | Record realised value for an open reporting period |
| `POST /api/v1/benefits/:id/actuals/verify` | Strategy Office, System Admin | Verify a recorded figure |

## 20.2 Recording KPI actuals

One reading per KPI per reporting period (the month in a monthly cycle).

- **KPI owners** record readings for the KPIs they own. Their readings are **unverified**
  until the Strategy Office verifies them, and they can correct them until then. Recording
  someone else's KPI is `403 NOT_KPI_OWNER`; changing a verified reading is
  `409 KPI_ACTUAL_VERIFIED` ("ask the Strategy Office to correct it").
- **The Strategy Office** records any KPI. Their readings are verified as they are saved, and
  they may correct a verified reading (it stays verified, under their name).
- **Verifying** takes a list of KPIs. Readings already verified are left as they are; a KPI
  with no reading this period is `409 KPI_ACTUAL_MISSING`.
- A **locked** period's readings are part of the record: writes are `409 PERIOD_LOCKED`.
- Readings are validated field by field: each KPI once per request, and only KPIs of the
  period's plan (`400 VALIDATION_FAILED`, paths like `actuals.2.kpiId`).

The sheet lists every KPI of the plan, in code order, with its pillar, owner, baseline, the
target due at the end of the period (with its label, e.g. FY2026), the **previous verified
reading**, this period's reading (who recorded and verified it) and `can.record` /
`can.verify` for the caller, plus counts of KPIs, readings recorded and readings verified.

**Only verified readings count.** When a reading is verified (or saved by the Strategy
Office), the KPI's latest value, its date (the period's end) and its trajectory are
recalculated, and then every pillar's and objective's impact score (chapter 16). Audit
events: `KPI_ACTUALS_RECORDED`, `KPI_ACTUALS_VERIFIED`, on the reporting period.

## 20.3 Trajectory

A KPI's trajectory compares its latest verified reading with the **target due next after
the reading's date** — FY2025 for a 2025 reading, FY2026 for a 2026 one, else the end-of-plan
target. Interim targets therefore phase the expectation over the plan. The reading's
progress from baseline to that target (chapter 12, `progressToTarget`) is banded with the
organisation's rules (chapter 7):

| Progress to the target due | Trajectory |
|---|---|
| ≥ `impact.onTrajectoryMinPct` (default 50%) | On trajectory |
| ≥ `impact.slightlyBehindMinPct` (default 40%) | Slightly behind |
| below | Off trajectory |
| no reading, baseline or target | Not measurable |

A "within range" KPI inside its range is on trajectory. Example: non-interest income share,
baseline 18%, FY2026 target 30%, September reading 23% → 41.7% of the way → slightly behind.

## 20.4 Performance overview

`GET /performance` returns the whole page in one call, for one **calendar year** (`year`,
default the current year, clamped to the plan; a year outside the plan is a
`400` on `year`). The years of the plan are listed for the period picker.

| Field | What it holds |
|---|---|
| `benefits.expected` | Financial benefits expected in the year, from approved business cases (initiatives approved, active, on hold or closed) |
| `benefits.expectedToDate` | Expected in quarters that have ended — the "YTD expectation" |
| `benefits.realisedToDate`, `realisedPctOfExpected` | Verified realised benefits in the year, and as a % of the YTD expectation |
| `benefits.quarters` | Q1–Q4: expected, realised (null until something is realised in a quarter still running), re-forecast, complete, capture rate (realised ÷ expected) |
| `kpis` | Counts by trajectory: on, slightly behind, off, not measurable |
| `lowValue` | "Delivered, but not creating value": closed initiatives, or active ones that are Green, whose impact is below `impact.lowValueThresholdPct`; lowest impact first (10 shown, exact count) |
| `scorecard` | Every KPI: pillar, baseline, the year's target, latest reading, trajectory and up to six verified readings (oldest first) for the trend line |
| `can.recordKpiActuals` | True for the Strategy Office and anyone who owns a KPI |
| `currency` | The organisation's currency, for the money figures |
| `benefits.real` | The year's realised value in the plan's starting prices, prices up % since, and % of the YTD expectation; null without an inflation measure (chapter 29.9) |
| `scorecard[].benchmark` | The sector or competitor indicator a KPI is compared with, its value at the KPI's latest reading, the gap and ahead/behind; null when not compared |

Amounts are whole currency units (the web app formats them, e.g. "₦4.2bn"). Benefits and
initiatives follow the viewer's visibility: sensitive initiatives count only for those who
may see them. Active initiatives in `lowValue` use the same rule as the dashboard's
delivery-vs-value matrix (`ON_PLAN_VALUE_LOW`), so the two screens agree.

## 20.5 Benefits per initiative

What an initiative should deliver, and what it has delivered (ADR-044). Every write
answers with the whole sheet (`InitiativeBenefits`), so the page updates at once.

- **A benefit** is money (in the organisation's currency) or another measure with its own
  unit ("NPS points"), with a name and how it is measured. Its **expected profile** is held
  by calendar quarter (`profile: [{ periodEnd: "2026-09-30", expected, forecast }]`), the
  same buckets as the Performance chart; any other date answers 400 on
  `profile.n.periodEnd`. The total and "expected by" are worked out from the profile.
- **Locked once delivery starts.** While the initiative is a draft or ready to start, its
  owner, sponsor and benefits owner add, change and remove benefits. From *Active* on,
  expected amounts stay as agreed (`409 BENEFIT_EXPECTED_LOCKED`): they **re-forecast**
  quarters instead, and only the Strategy Office changes expected amounts, adds or removes
  benefits. Removing one that has figures needs the Office (`409 BENEFIT_IN_USE`).
- **Realised value** is recorded per reporting period that has started and is not locked
  (`409 PERIOD_LOCKED`). Figures from the owner, sponsor or benefits owner wait for the
  Strategy Office to verify them; once verified only the Office changes them
  (`409 BENEFIT_ACTUAL_VERIFIED`). The Office's own figures count at once.
- **Only verified value counts**: in the benefit's realised to date, the initiative's
  totals and Performance and benefits (20.4). Waiting figures show separately.
- `real` gives the verified money realised in the plan's starting prices, when an
  inflation measure is chosen (chapter 29.9).
- Cancelled initiatives are read-only except for the Office. Audit events:
  `BENEFIT_ADDED`, `BENEFIT_CHANGED` (with `reforecast`), `BENEFIT_REMOVED`,
  `BENEFIT_REALISED_RECORDED`, `BENEFIT_REALISED_VERIFIED`.

## 20.6 Not yet

- **Benefits review requests** (asking an owner to review a benefit after closure) are not
  built; reminders (chapter 25) do not yet cover benefits waiting for verification.
- **Initiative impact** (`impactScore`, `impactSummary`) is still assessed rather than
  calculated from linked KPIs and benefits.
- **Financial years** are calendar years; organisations with another year end come with
  the Administration settings.
