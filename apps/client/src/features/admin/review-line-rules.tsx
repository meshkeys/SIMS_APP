import { Card, CardBody, CardHeader } from '@/components/ui/card';
import type { RulesSectionProps } from './rules-draft';

/**
 * The reporting line (slice 56e2, ADR-072): who checks a monthly update, in
 * order. The Strategy Office always verifies the figures; the owner's line
 * manager may check first and the sponsor may confirm after. Part of the
 * versioned rules; a cycle keeps the line it opened with.
 */
export function ReviewLineRules({
  draft,
  onChange,
  editable,
}: RulesSectionProps) {
  const line = draft.reviewLine;
  return (
    <Card aria-labelledby="review-line-title">
      <CardHeader
        titleId="review-line-title"
        title="Who checks an update"
        description="The order every monthly update passes, from the owner to the report. Changes apply from the next cycle opened."
      />
      <CardBody>
        <ol className="flex flex-col divide-y divide-border">
          <Step n={1} title="The owner submits">
            Their update, with evidence where a claim rises.
          </Step>
          <Step n={2} title="The owner’s line manager checks">
            <Toggle
              checked={line.lineManagerFirst}
              disabled={!editable}
              onChange={(v) =>
                onChange((c) => (c.reviewLine.lineManagerFirst = v))
              }
            >
              Line managers check their people’s updates first
            </Toggle>
            <span className="mt-1 block">
              The line manager is the owner’s manager on the people list. They
              mark it checked or send it back; owners without one go straight to
              the Strategy Office.
            </span>
          </Step>
          <Step n={3} title="The Strategy Office verifies (always)">
            The independent check: the figures it verifies are the ones progress
            and health are measured on.
          </Step>
          <Step n={4} title="The sponsor confirms">
            <Toggle
              checked={line.sponsorConfirms}
              disabled={!editable}
              onChange={(v) =>
                onChange((c) => (c.reviewLine.sponsorConfirms = v))
              }
            >
              Sponsors confirm verified updates
            </Toggle>
            <span className="mt-1 block">
              Off, the Strategy Office’s verification approves the update.
            </span>
          </Step>
          <Step n={5} title="The period is locked into the report">
            What the Board pack is built from.
          </Step>
        </ol>
      </CardBody>
    </Card>
  );
}

function Step({
  n,
  title,
  children,
}: {
  n: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex gap-3 py-3">
      <span
        aria-hidden
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-muted text-xs font-semibold text-ink"
      >
        {n}
      </span>
      <div className="min-w-0 text-sm">
        <p className="font-medium text-ink">{title}</p>
        <div className="mt-0.5 text-ink-muted">{children}</div>
      </div>
    </li>
  );
}

function Toggle({
  checked,
  disabled,
  onChange,
  children,
}: {
  checked: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-center gap-2 text-ink">
      <input
        type="checkbox"
        className="size-4 accent-primary"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {children}
    </label>
  );
}
