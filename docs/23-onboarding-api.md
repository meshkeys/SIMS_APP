# 23. Workspace set-up API

After sign-up, the founder sets the workspace up in four steps: **organisation**,
**vision**, **pillars** and **team** (ADR-037). Objectives, initiatives and tasks are not
part of set-up: the heads of unit add them on the Plan page, through the strategy and
delivery APIs (chapters 12 and 13). Each step moves the organisation's `onboardingStep`
forward, so "Save and finish later" resumes at the next step. The pillars step saves its
items as they are typed, then records the step with `PUT /onboarding/progress`.
While the organisation is `ONBOARDING`, every step can be saved again; finishing makes it
`ACTIVE`.

## 23.1 Endpoints

| Method & path | Who | Purpose |
|---|---|---|
| `GET /api/v1/onboarding` | Strategy Office, Admin | Where set-up stands, with everything each step shows |
| `PUT /api/v1/onboarding/organisation` | Strategy Office, Admin | Step 1: name, sector, country, currency, time zone, financial year |
| `PUT /api/v1/onboarding/vision` | Strategy Office, Admin | Step 2: vision, mission, values, aspiration, plan name and period; the first save creates the plan |
| `PUT /api/v1/onboarding/progress` | Strategy Office, Admin | Steps 3 and 4: record the step as done (`{ step: 'pillars' }` or `team`); only ever moves forward |
| `PUT /api/v1/onboarding/framework` | Strategy Office, Admin | Rename the levels and terminology ("Use different words?"), or change the template before go-live |
| `PUT /api/v1/onboarding/governance` | Strategy Office, Admin | The starting rules, before go-live (no longer a wizard step) |
| `POST /api/v1/onboarding/complete` | Strategy Office, Admin | Finish: the workspace becomes active |
| `GET /api/v1/custom-fields` | any member | Extra fields, by record type and order |
| `POST /api/v1/custom-fields` | Strategy Office, Admin | Add an extra field |
| `DELETE /api/v1/custom-fields/:id` | Strategy Office, Admin | Remove an extra field |

The team step uses the invitations API (chapter 5); the pillars step uses the strategy
API (chapter 12). Once set-up is finished, the organisation,
governance and complete writes answer `409 ONBOARDING_FINISHED`: from then on those things
change in Administration (chapter 19), where rule changes follow maker-checker. The
**framework**, **vision** and **progress** saves stay open after go-live (ADR-035), so the
strategy steps can be revisited. A different `template` is then refused with `409 FRAMEWORK_LOCKED`.

## 23.2 The state

`GET /onboarding` (and every save) returns:

- `status` and `step` (the last step saved, 0–4; sign-up saves step 1);
- `organisation` — the settings (chapter 19.6);
- `plan` — the plan being set up, or `null` before the vision step: name, template,
  period, statements, `levels` and `elementCount`;
- `rules` — the rules in force (version 1 during set-up);
- `invitations.pending` and `customFields`;
- `missing` — required steps not saved yet (`organisation`, `vision`, `pillars`; the rest
  are optional), and `canComplete` (a plan exists and set-up is not finished).

## 23.3 The steps

- **Organisation.** The fields from sign-up, editable, plus the financial year start month.
  Time zone and currency are checked as in Administration.
- **Vision.** Plan name and period (end on or after start), vision, mission, values (up to
  20) and aspiration. The **first save creates the plan** with the strategic pillars
  framework (Strategic pillar → Strategic objective). The period the wizard suggests is
  three financial years from the start of the current one.
- **Pillars.** The areas the organisation is built around, as the Board set them. Nobody
  owns a pillar. Saved item by item (`createElement`, `updateElement`, `deleteElement`),
  then `PUT /onboarding/progress` with `pillars`.
- **Team.** Invitations go out as they are made (the wizard suggests the head of unit
  role); then `progress` with `team`, then **finish**.
- **Framework (optional).** Renames levels in place by `id`, with the plans API rules (a level
  holding items cannot be removed: `409 LEVEL_IN_USE`). Before go-live another template
  starts the levels again unless KPIs or initiatives exist (`409 FRAMEWORK_IN_USE`). After
  go-live a different template is refused (`409 FRAMEWORK_LOCKED`).
- **Governance (optional, before go-live).** A full ruleset (chapter 7) that replaces
  version 1 in place (ADR-032). The wizard no longer asks: sign-up's defaults apply.
- **Finish.** Needs the plan; sets the organisation `ACTIVE` with step 4. Audit event
  `ONBOARDING_COMPLETED`. Signed-in people see the new status at their next session
  refresh.

## 23.4 Custom fields

Extra fields an organisation records on its items, e.g. "Budget code" or "Funding source"
on initiatives (the default record type; KPIs, strategy elements, milestones and risks are
allowed too). Types: text, number, currency, date, choice, multiple choice, yes/no and
person. Choice fields need at least two options; other types take none. The machine `key`
comes from the label ("Funding source" → `funding_source`) and must be unique per record
type (`409 FIELD_EXISTS`). Removing a field keeps values already saved on records. This
slice stores the definitions; the forms that fill them in come with the screens that edit
each record. Audit events: `CUSTOM_FIELD_CREATED`, `CUSTOM_FIELD_DELETED`.
