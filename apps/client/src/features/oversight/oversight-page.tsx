import {
  OVERSIGHT_ROLES,
  type Oversight,
  type OversightCheck,
  type OversightGroup,
  type OversightItem,
} from '@sims/contracts';
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { CircleCheck, CircleDashed, Clock, TrendingDown } from 'lucide-react';
import { useState } from 'react';
import { useSession } from '@/auth/use-auth';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Select } from '@/components/ui/form';
import { HeroBanner } from '@/components/ui/hero-banner';
import { PageHeader } from '@/components/ui/page-header';
import { StatTileBody } from '@/components/ui/stat-tile';
import { heroSelect, statTileLink } from '@/components/ui/styles';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { hasAnyRole } from '@/lib/access';
import { useApiQuery } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import { CHECK_TEXT, GROUP_TEXT } from './check-text';
import { DeliveryOversightView } from './delivery-oversight';
import { ViewSwitch } from './view-switch';

const route = getRouteApi('/app/oversight');

/** Items shown before "Show all". */
const FIRST = 5;

/**
 * Oversight (ADR-042): for the Strategy Office, MD/CEO and Board, what is
 * missing, overdue or off track across the plan, and who to follow up with.
 */
export function OversightPage() {
  const session = useSession();
  if (!hasAnyRole(session, OVERSIGHT_ROLES)) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Oversight" />
        <Card>
          <EmptyState
            title="For the Strategy Office, MD and Board"
            description="This page shows what needs following up across the plan. Your own work is under My work."
          />
        </Card>
      </div>
    );
  }
  return <OversightChoice />;
}

function OversightChoice() {
  const { view } = route.useSearch();
  return view === 'delivery' ? <DeliveryOversightView /> : <OversightView />;
}

function OversightView() {
  const { pillar } = route.useSearch();
  const oversight = useApiQuery(
    'getOversight',
    { query: { pillarId: pillar } },
    { placeholderData: (previous) => previous },
  );

  if (oversight.isPending) {
    return (
      <div className="flex flex-col gap-6">
        <output className="sr-only">Loading oversight…</output>
        <Skeleton className="h-16" />
        <Skeleton className="h-28" />
        <Skeleton className="h-96" />
      </div>
    );
  }
  if (oversight.isError) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Oversight" />
        <ViewSwitch view="plan" />
        <Card>
          {oversight.error.code === 'NO_PLAN' ? (
            <EmptyState
              title="No strategic plan yet"
              description="Once the plan has pillars, this page shows what is missing, overdue or off track."
            />
          ) : (
            <ErrorState
              error={oversight.error}
              onRetry={() => void oversight.refetch()}
            />
          )}
        </Card>
      </div>
    );
  }
  const data = oversight.data;
  return (
    <div className="flex flex-col gap-6">
      <HeroBanner
        context={data.plan.name}
        title="Oversight"
        description="What needs following up across the plan: gaps, missed dates and work off track, with who should act on each. Heads of unit fix them on the Plan page and their initiatives."
        actions={<PillarSelect data={data} />}
      />
      <ViewSwitch view="plan" />
      <Totals counts={data.counts} />
      <People people={data.people} />
      {(['MISSING', 'OVERDUE', 'OFF_TRACK'] as const).map((group) => (
        <Group
          key={group}
          group={group}
          checks={data.checks.filter((c) => c.group === group)}
        />
      ))}
    </div>
  );
}

function PillarSelect({ data }: { data: Oversight }) {
  const navigate = useNavigate();
  return (
    <label className="flex items-center gap-2 text-sm text-sidebar-muted">
      Show
      <Select
        value={data.scope?.id ?? ''}
        className={cn(heroSelect, 'min-w-48')}
        onChange={(event) =>
          void navigate({
            to: '/oversight',
            search: event.target.value ? { pillar: event.target.value } : {},
          })
        }
      >
        <option value="">The whole plan</option>
        {data.pillars.map((p) => (
          <option key={p.id} value={p.id}>
            {p.code} · {p.title}
          </option>
        ))}
      </Select>
    </label>
  );
}

const GROUP_TILE = {
  MISSING: { icon: CircleDashed, tint: 'neutral' },
  OVERDUE: { icon: Clock, tint: 'warning' },
  OFF_TRACK: { icon: TrendingDown, tint: 'danger' },
} as const;

function Totals({ counts }: { counts: Oversight['counts'] }) {
  return (
    <section aria-label="Totals">
      <ul className="grid gap-4 sm:grid-cols-3">
        {(['MISSING', 'OVERDUE', 'OFF_TRACK'] as const).map((group) => (
          <li key={group}>
            <a href={`#${group.toLowerCase()}`} className={statTileLink}>
              <StatTileBody
                label={GROUP_TEXT[group].title}
                value={counts[group]}
                note={GROUP_TEXT[group].note}
                icon={GROUP_TILE[group].icon}
                tint={GROUP_TILE[group].tint}
              />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

const personName = (p: { name: string; invited: boolean }) =>
  p.invited ? `${p.name} (invited)` : p.name;

function People({ people }: { people: Oversight['people'] }) {
  if (people.length === 0) return null;
  return (
    <Card aria-labelledby="follow-up">
      <CardHeader
        titleId="follow-up"
        title="Who to follow up with"
        description="The people with the most to act on, most overdue first."
      />
      <CardBody className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border text-xs text-ink-muted">
            <tr>
              <th scope="col" className="py-2 pr-3 font-medium">
                Person
              </th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">
                Missing
              </th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">
                Overdue
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                Off track
              </th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr
                key={`${p.invited}|${p.name}`}
                className="border-b border-border last:border-0"
              >
                <th scope="row" className="py-2 pr-3 font-normal text-ink">
                  {personName(p)}
                </th>
                <td className="tabular py-2 pr-3 text-right">{p.missing}</td>
                <td
                  className={cn(
                    'tabular py-2 pr-3 text-right',
                    p.overdue > 0 && 'font-semibold text-warning',
                  )}
                >
                  {p.overdue}
                </td>
                <td className="tabular py-2 text-right">{p.offTrack}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardBody>
    </Card>
  );
}

function Group({
  group,
  checks,
}: {
  group: OversightGroup;
  checks: OversightCheck[];
}) {
  const found = checks.filter((c) => c.total > 0);
  const clear = checks.filter((c) => c.total === 0);
  const headingId = `${group.toLowerCase()}-heading`;
  return (
    <section
      id={group.toLowerCase()}
      aria-labelledby={headingId}
      className="flex scroll-mt-6 flex-col gap-4"
    >
      <h2 id={headingId} className="text-lg font-semibold text-ink">
        {GROUP_TEXT[group].title}
      </h2>
      {found.map((check) => (
        <CheckCard key={check.key} check={check} />
      ))}
      {clear.length > 0 && (
        <p className="flex items-start gap-2 text-sm text-ink-muted">
          <CircleCheck
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-success"
          />
          <span>
            {found.length ? 'Nothing else: ' : 'All clear: '}
            {clear.map((c) => CHECK_TEXT[c.key].title.toLowerCase()).join(', ')}
            .
          </span>
        </p>
      )}
    </section>
  );
}

function CheckCard({ check }: { check: OversightCheck }) {
  const [all, setAll] = useState(false);
  const text = CHECK_TEXT[check.key];
  const titleId = `check-${check.key}`;
  const items = all ? check.items : check.items.slice(0, FIRST);
  return (
    <Card aria-labelledby={titleId}>
      <CardHeader
        titleId={titleId}
        title={`${text.title} · ${check.total}`}
        description={text.hint}
      />
      <CardBody className="pt-3">
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <ItemRow
              key={`${item.kind}-${item.id}`}
              item={item}
              group={check.group}
              sentence={check.key === 'INITIATIVE_SLIPPING'}
            />
          ))}
        </ul>
        {check.items.length > FIRST && (
          <Button variant="link" className="mt-3" onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${check.items.length}`}
          </Button>
        )}
        {all && check.total > check.items.length && (
          <p className="mt-2 text-xs text-ink-muted">
            Showing the first {check.items.length} of {check.total}.
          </p>
        )}
      </CardBody>
    </Card>
  );
}

const KIND_WORD: Record<OversightItem['kind'], string> = {
  PILLAR: 'Pillar',
  OBJECTIVE: 'Objective',
  INITIATIVE: 'Initiative',
  MILESTONE: 'Milestone',
  TASK: 'Task',
};

/** Overdue amber; delayed and expired red; at risk amber; gaps grey. */
function toneOf(group: OversightGroup, detail: string): Tone {
  if (group === 'OVERDUE') return 'warning';
  if (detail === 'Delayed' || detail.endsWith('expired')) return 'danger';
  return group === 'OFF_TRACK' ? 'warning' : 'neutral';
}

function ItemRow({
  item,
  group,
  sentence = false,
}: {
  item: OversightItem;
  group: OversightGroup;
  /** The detail is a sentence (an early warning): shown under the item, not as a badge. */
  sentence?: boolean;
}) {
  const label = (
    <>
      {item.code && (
        <span className="mr-2 font-mono text-xs text-ink-muted">
          {item.code}
        </span>
      )}
      {item.title}
    </>
  );
  const linkClass =
    'font-medium text-ink underline-offset-4 hover:text-primary hover:underline';
  const where = [
    item.context ? `${KIND_WORD[item.kind]} of ${item.context}` : null,
    item.pillar ? `${item.pillar.code} · ${item.pillar.title}` : null,
  ]
    .filter(Boolean)
    .join(' — ');
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 py-2.5">
      <div className="min-w-0">
        {item.initiativeId ? (
          <Link
            to="/initiatives/$id"
            params={{ id: item.initiativeId }}
            className={linkClass}
          >
            {label}
          </Link>
        ) : (
          <Link
            to="/strategy"
            search={{ element: item.elementId ?? undefined }}
            className={linkClass}
          >
            {label}
          </Link>
        )}
        {where && <p className="text-xs text-ink-muted">{where}</p>}
      </div>
      <div className="flex items-center gap-3 text-sm">
        <span className="text-ink-muted">
          {item.responsible ? personName(item.responsible) : 'Strategy Office'}
        </span>
        {sentence ? (
          <Badge tone="warning">Early warning</Badge>
        ) : (
          item.detail && (
            <Badge tone={toneOf(group, item.detail)}>{item.detail}</Badge>
          )
        )}
      </div>
      {sentence && item.detail && (
        <p className="basis-full text-sm text-ink">{item.detail}</p>
      )}
    </li>
  );
}
