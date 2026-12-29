import {
  DECISION_LEVEL_LABELS,
  DECISION_LEVELS,
  type DecisionLevel,
  decisionRightsWords,
  projectRightsWords,
} from '@sims/contracts';
import { useId, useState } from 'react';
import { useSession } from '@/auth/use-auth';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form';
import { formatMoney } from '@/lib/format';
import { NumberSetting } from './rule-fields';
import type { RulesSectionProps } from './rules-draft';

/**
 * Decision rights (ADR-063): who approves a change to an initiative in
 * delivery. The sponsor decides small changes, the MD/CEO larger ones and
 * the Board anything beyond the MD/CEO's limits. Project resource requests
 * go to the project's approver, then the MD/CEO (ADR-079).
 */
export function DecisionRightsRules({
  draft,
  onChange,
  errors,
  editable,
}: RulesSectionProps) {
  const { organisation } = useSession();
  const currency = organisation.currency;
  const rights = draft.decisionRights;
  const words = decisionRightsWords(rights, (v) => formatMoney(v, currency));
  const scopeId = useId();
  const error = (path: string) => errors.get(`decisionRights.${path}`);
  const project = draft.projectRights;
  const projectError = (path: string) => errors.get(`projectRights.${path}`);

  return (
    <div className="flex flex-col gap-6">
      <Card aria-labelledby="rights-budget-title">
        <CardHeader
          titleId="rights-budget-title"
          title="Budget changes"
          description="A rise must be within both limits of a level. Leave an amount empty for no amount limit. Cuts stay with the sponsor."
        />
        <CardBody className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <fieldset className="m-0 flex flex-col gap-3 rounded-md border border-border p-3">
              <legend className="px-1 text-sm font-semibold text-ink">
                Executive sponsor
              </legend>
              <NumberSetting
                label="Sponsor: rise up to"
                unit="% of the baseline"
                max={1000}
                value={rights.budget.sponsorMaxPct}
                disabled={!editable}
                error={error('budget.sponsorMaxPct')}
                onChange={(v) =>
                  onChange((c) => (c.decisionRights.budget.sponsorMaxPct = v))
                }
              />
              <AmountSetting
                label={`Sponsor: and up to (${currency})`}
                value={rights.budget.sponsorMaxAmount}
                disabled={!editable}
                error={error('budget.sponsorMaxAmount')}
                onChange={(v) =>
                  onChange(
                    (c) => (c.decisionRights.budget.sponsorMaxAmount = v),
                  )
                }
              />
            </fieldset>
            <fieldset className="m-0 flex flex-col gap-3 rounded-md border border-border p-3">
              <legend className="px-1 text-sm font-semibold text-ink">
                MD/CEO
              </legend>
              <AmountSetting
                label="MD/CEO: rise up to (% of the baseline)"
                value={rights.budget.ceoMaxPct}
                disabled={!editable}
                error={error('budget.ceoMaxPct')}
                onChange={(v) =>
                  onChange((c) => (c.decisionRights.budget.ceoMaxPct = v))
                }
              />
              <AmountSetting
                label={`MD/CEO: and up to (${currency})`}
                value={rights.budget.ceoMaxAmount}
                disabled={!editable}
                error={error('budget.ceoMaxAmount')}
                onChange={(v) =>
                  onChange((c) => (c.decisionRights.budget.ceoMaxAmount = v))
                }
              />
            </fieldset>
          </div>
          <p className="text-sm text-ink-muted">{words.budget}.</p>
        </CardBody>
      </Card>

      <Card aria-labelledby="rights-dates-title">
        <CardHeader
          titleId="rights-dates-title"
          title="Date changes"
          description="Measured by how much later the end date moves. Moving milestones while keeping the end date stays with the sponsor."
        />
        <CardBody className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <NumberSetting
              label="Sponsor: up to"
              unit="days later"
              max={3650}
              value={rights.dates.sponsorMaxDays}
              disabled={!editable}
              error={error('dates.sponsorMaxDays')}
              onChange={(v) =>
                onChange((c) => (c.decisionRights.dates.sponsorMaxDays = v))
              }
            />
            <AmountSetting
              label="MD/CEO: up to (days later)"
              value={rights.dates.ceoMaxDays}
              disabled={!editable}
              error={error('dates.ceoMaxDays')}
              onChange={(v) =>
                onChange((c) => (c.decisionRights.dates.ceoMaxDays = v))
              }
            />
          </div>
          <p className="text-sm text-ink-muted">{words.dates}.</p>
        </CardBody>
      </Card>

      <Card aria-labelledby="rights-scope-title">
        <CardHeader
          titleId="rights-scope-title"
          title="Scope changes"
          description="Who approves a change to what an initiative will deliver."
        />
        <CardBody className="flex flex-col gap-1">
          <label htmlFor={scopeId} className="text-sm font-medium text-ink">
            Approved by
          </label>
          <Select
            id={scopeId}
            className="w-60"
            value={rights.scope}
            disabled={!editable}
            onChange={(e) =>
              onChange(
                (c) =>
                  (c.decisionRights.scope = e.target.value as DecisionLevel),
              )
            }
          >
            {DECISION_LEVELS.map((level) => (
              <option key={level} value={level}>
                {DECISION_LEVEL_LABELS[level]}
              </option>
            ))}
          </Select>
        </CardBody>
      </Card>

      <p className="text-sm text-ink-muted">
        Nobody approves their own request: when the sponsor asks, the MD/CEO
        decides; when the only MD/CEO asks, the Board does. The Board cannot see
        sensitive initiatives, so their changes stay with the MD/CEO.
      </p>

      <Card aria-labelledby="rights-project-title">
        <CardHeader
          titleId="rights-project-title"
          title="Project resource requests"
          description="Each project names an approver in its settings, picked by department. The approver decides a request within both limits; the MD/CEO decides above them. Leave a limit empty for no limit."
        />
        <CardBody className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <AmountSetting
              label="Approver: up to (% of the project’s budget)"
              value={project.approverMaxPct}
              disabled={!editable}
              error={projectError('approverMaxPct')}
              onChange={(v) =>
                onChange((c) => (c.projectRights.approverMaxPct = v))
              }
            />
            <AmountSetting
              label={`Approver: and up to (${currency})`}
              value={project.approverMaxAmount}
              disabled={!editable}
              error={projectError('approverMaxAmount')}
              onChange={(v) =>
                onChange((c) => (c.projectRights.approverMaxAmount = v))
              }
            />
          </div>
          <p className="text-sm text-ink-muted">
            {projectRightsWords(project, (v) => formatMoney(v, currency))}.
            Nobody decides their own request: when the approver asks, or the
            project has none, the MD/CEO decides. The Strategy Office sees every
            request and decision.
          </p>
        </CardBody>
      </Card>
    </div>
  );
}

/** A limit that may be left empty for "no limit". */
function AmountSetting({
  label,
  value,
  onChange,
  disabled,
  error,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  disabled?: boolean;
  error?: string;
}) {
  const id = useId();
  const [text, setText] = useState(value === null ? '' : String(value));
  const [seen, setSeen] = useState(value);
  // A new value from outside (e.g. Discard) replaces the text.
  if (value !== seen) {
    setSeen(value);
    if ((text.trim() === '' ? null : Number(text)) !== value)
      setText(value === null ? '' : String(value));
  }
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        placeholder="No limit"
        className="h-9 w-48"
        value={text}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => {
          setText(e.target.value);
          const raw = e.target.value.trim();
          const next = raw === '' ? null : Number(raw);
          if (next === null || Number.isFinite(next)) {
            setSeen(next);
            onChange(next);
          }
        }}
      />
      {error && (
        <p id={`${id}-error`} className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
