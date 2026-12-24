import type { InitiativeDetail, InitiativeStatus } from '@sims/contracts';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { HEALTH_DISPLAY } from '@/lib/health';
import {
  formatDate,
  formatInstantDate,
  formatMoney,
  formatPercent,
} from '@/lib/format';
import { cn } from '@/lib/cn';
import { useApiMutation } from '@/lib/api/query';
import { errorMessage } from '@/lib/api/errors';
import { inviteeNote } from '@/lib/assignee';
import { moveLabel, STATUS_LABELS } from './labels';
import { ReviewBadge } from './review-badge';
import { useApplyDetail } from './use-apply-detail';

export function InitiativeHeader({
  initiative,
  onMove,
  onEdit,
  onEditObjectives,
  onRequestChange,
}: {
  initiative: InitiativeDetail;
  onMove: (to: InitiativeStatus) => void;
  onEdit: () => void;
  onEditObjectives: () => void;
  onRequestChange: () => void;
}) {
  const health = initiative.health;
  const shown = HEALTH_DISPLAY[health.effective];
  const primary = initiative.contributesTo.filter((c) => c.isPrimary);
  const others = initiative.contributesTo.filter((c) => !c.isPrimary);

  return (
    <header className="flex flex-col gap-4">
      <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
        <ol className="flex gap-1.5">
          <li>
            <Link
              to="/initiatives"
              className="text-primary underline underline-offset-4"
            >
              Initiatives
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="font-mono">
            {initiative.code}
          </li>
        </ol>
      </nav>

      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xl font-semibold tracking-tight text-ink md:text-[1.75rem]">
            <span
              aria-hidden="true"
              className="rounded-md bg-primary px-2 py-0.5 font-mono text-sm font-medium tracking-normal text-on-primary"
            >
              {initiative.code}
            </span>
            {initiative.title}
          </h1>
          <ul className="mt-2 flex flex-wrap gap-2" aria-label="Summary">
            {initiative.status === 'ACTIVE' ? (
              <li>
                <Badge tone={shown.tone} dot>
                  {shown.label}
                  {health.override && ' · overridden'}
                </Badge>
              </li>
            ) : (
              <li>
                <Badge tone="info">{STATUS_LABELS[initiative.status]}</Badge>
              </li>
            )}
            <li>
              <ReviewBadge review={initiative.review} />
            </li>
            <li>
              <Badge>Priority {initiative.priority}</Badge>
            </li>
            {initiative.pillar && (
              <li>
                <Badge>{initiative.pillar.title}</Badge>
              </li>
            )}
            {initiative.contributesTo.length > 0 && (
              <li className="flex items-center gap-1">
                <Badge>
                  Contributes to{' '}
                  {[...primary, ...others].map((c) => c.code).join(' · ')}
                </Badge>
                {initiative.can.changeObjectives && (
                  <Button
                    variant="link"
                    size="sm"
                    className="text-xs"
                    onClick={onEditObjectives}
                    aria-label="Change what it contributes to"
                  >
                    Change
                  </Button>
                )}
              </li>
            )}
            {initiative.isSensitive && (
              <li>
                <Badge tone="warning">Restricted</Badge>
              </li>
            )}
          </ul>
        </div>

        <div className="flex shrink-0 flex-wrap gap-2">
          {initiative.can.review && <ReviewButton initiative={initiative} />}
          {initiative.can.editFields.length > 0 && (
            <Button variant="secondary" onClick={onEdit}>
              Edit details
            </Button>
          )}
          {initiative.can.requestChange && (
            <Button variant="secondary" onClick={onRequestChange}>
              Request change
            </Button>
          )}
          {initiative.can.changeStatus.length > 0 && (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <Button variant="secondary">
                  Change status
                  <ChevronDown aria-hidden="true" />
                </Button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={6}
                  className="z-50 min-w-52 rounded-md border border-border bg-surface p-1 text-sm shadow-lg"
                >
                  {initiative.can.changeStatus.map((to) => (
                    <DropdownMenu.Item
                      key={to}
                      onSelect={() => onMove(to)}
                      className={cn(
                        'cursor-pointer rounded px-3 py-2 outline-none select-none data-[highlighted]:bg-neutral-soft',
                        to === 'CANCELLED' ? 'text-danger' : 'text-ink',
                      )}
                    >
                      {moveLabel(initiative.status, to)}
                    </DropdownMenu.Item>
                  ))}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          )}
        </div>
      </div>
    </header>
  );
}

/** Clears the "to be reviewed" marker; the work never waited for it. */
function ReviewButton({ initiative }: { initiative: InitiativeDetail }) {
  const apply = useApplyDetail(initiative.id);
  const review = useApiMutation('reviewInitiative', { onSuccess: apply });
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        loading={review.isPending}
        onClick={() => review.mutate({ params: { id: initiative.id } })}
      >
        Mark as reviewed
      </Button>
      {review.isError && (
        <p role="alert" className="text-xs text-danger">
          {errorMessage(review.error)}
        </p>
      )}
    </div>
  );
}

/** Owner, sponsor, benefits owner, baseline, budget, last verified update. */
export function FactsStrip({
  initiative,
  currency,
  timeZone,
}: {
  initiative: InitiativeDetail;
  currency: string;
  timeZone: string;
}) {
  const person = (p: InitiativeDetail['owner']) =>
    p ? (p.jobTitle ?? p.name) : 'Not assigned';
  const avatar = (p: InitiativeDetail['owner']) =>
    p ? <Initials name={p.name} /> : null;
  const { start, end } = initiative.baseline;
  const budget = initiative.budget;
  const facts: {
    label: string;
    value: string;
    title?: string;
    avatar?: ReactNode;
  }[] = [
    {
      label: 'Initiative owner',
      avatar: avatar(initiative.owner),
      value:
        !initiative.owner && initiative.ownerInvitee
          ? inviteeNote(initiative.ownerInvitee)
          : person(initiative.owner),
      title: initiative.owner?.name ?? initiative.ownerInvitee?.email,
    },
    {
      label: 'Executive sponsor',
      avatar: avatar(initiative.sponsor),
      value: person(initiative.sponsor),
      title: initiative.sponsor?.name,
    },
    {
      label: 'Benefits owner',
      avatar: avatar(initiative.benefitsOwner),
      value: person(initiative.benefitsOwner),
      title: initiative.benefitsOwner?.name,
    },
    {
      label: 'Baseline dates',
      value:
        start && end ? `${formatDate(start)} – ${formatDate(end)}` : 'Not set',
    },
    {
      label: 'Budget',
      value:
        budget.baseline === null
          ? 'Not set'
          : `${formatMoney(budget.baseline, currency)}${
              budget.spentPct === null
                ? ''
                : ` · ${formatPercent(budget.spentPct)} spent`
            }`,
    },
    {
      label: 'Last verified update',
      value: initiative.lastVerifiedUpdateAt
        ? formatInstantDate(initiative.lastVerifiedUpdateAt, timeZone)
        : 'None yet',
    },
  ];
  return (
    <Card>
      <dl className="grid grid-cols-2 divide-border sm:grid-cols-3 lg:grid-cols-6 lg:divide-x">
        {facts.map((fact) => (
          <div key={fact.label} className="px-4 py-3.5">
            <dt className="text-[0.6875rem] font-semibold tracking-wider text-ink-muted uppercase">
              {fact.label}
            </dt>
            <dd
              className="mt-1.5 flex items-center gap-2 text-sm font-medium text-ink"
              title={fact.title}
            >
              {fact.avatar}
              <span className="min-w-0">{fact.value}</span>
            </dd>
          </div>
        ))}
      </dl>
      {initiative.forecastEnd && end && initiative.forecastEnd > end && (
        <p className="border-t border-border px-4 py-2 text-xs text-danger">
          Forecast to finish {formatDate(initiative.forecastEnd)}, after the
          baseline end date.
        </p>
      )}
    </Card>
  );
}

/** A person's initials in a small gold-tinted circle (decorative). */
function Initials({ name }: { name: string }) {
  const parts = name.trim().split(/\s+/);
  const letters = (
    (parts[0]?.[0] ?? '') + (parts.at(-1)?.[0] ?? '')
  ).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-gold/15 text-[0.6875rem] font-semibold text-impact-text ring-1 ring-gold/30"
    >
      {letters}
    </span>
  );
}
