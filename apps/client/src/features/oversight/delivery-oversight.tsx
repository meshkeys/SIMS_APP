import type { DeliveryHolder, DeliveryOversight } from '@sims/contracts';
import { Link } from '@tanstack/react-router';
import {
  CalendarClock,
  Clock,
  FolderKanban,
  ListChecks,
  Lock,
  TrendingDown,
} from 'lucide-react';
import { useState } from 'react';
import { Badge, HealthBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { HeroBanner } from '@/components/ui/hero-banner';
import { StatTileBody } from '@/components/ui/stat-tile';
import { statTileFrame } from '@/components/ui/styles';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { useApiQuery } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import { formatDate, plural } from '@/lib/format';
import { PROJECT_STATUS } from '../projects/labels';
import { ViewSwitch } from './view-switch';

/** Overdue items shown before "Show all". */
const FIRST = 8;

const holder = (p: DeliveryHolder | null) =>
  p
    ? `${p.name}${p.jobTitle ? `, ${p.jobTitle}` : ''}${p.invited ? ' (invited)' : ''}`
    : 'Nobody yet';

/**
 * Projects and meetings in Oversight (slice 48b): running projects worst
 * first, the view by department, overdue project work and action items, and
 * who to follow up with.
 */
export function DeliveryOversightView() {
  const delivery = useApiQuery('getDeliveryOversight', {});
  const hero = (
    <HeroBanner
      context="Projects and meetings"
      title="Oversight"
      description="Projects outside the plan and the action items from meetings: what is off track or overdue, by department, and who should act on each."
    />
  );

  if (delivery.isPending) {
    return (
      <div className="flex flex-col gap-6">
        {hero}
        <ViewSwitch view="delivery" />
        <output className="sr-only">Loading oversight…</output>
        <Skeleton className="h-28" />
        <Skeleton className="h-96" />
      </div>
    );
  }
  if (delivery.isError) {
    return (
      <div className="flex flex-col gap-6">
        {hero}
        <ViewSwitch view="delivery" />
        <Card>
          <ErrorState
            error={delivery.error}
            onRetry={() => void delivery.refetch()}
          />
        </Card>
      </div>
    );
  }
  const data = delivery.data;
  const empty =
    data.projects.length === 0 &&
    data.departments.length === 0 &&
    data.overdue.total === 0;
  return (
    <div className="flex flex-col gap-6">
      {hero}
      <ViewSwitch view="delivery" />
      <Totals data={data} />
      {empty ? (
        <Card>
          <EmptyState
            title="No projects or action items yet"
            description="Once projects are running or meetings give out action items, this shows what needs following up."
          />
        </Card>
      ) : (
        <>
          <Projects projects={data.projects} />
          <Departments departments={data.departments} />
          <Overdue overdue={data.overdue} />
          <People people={data.people} />
        </>
      )}
      {data.meetings && <Meetings meetings={data.meetings} />}
    </div>
  );
}

function Totals({ data }: { data: DeliveryOversight }) {
  const tiles = [
    {
      label: 'Running projects',
      value: data.counts.running,
      note: 'Planning, active or on hold',
      icon: FolderKanban,
      tint: 'primary',
    },
    {
      label: 'Off track',
      value: data.counts.offTrack,
      note: 'Projects red or amber',
      icon: TrendingDown,
      tint: 'danger',
    },
    {
      label: 'Overdue project work',
      value: data.counts.overdueProjectWork,
      note: 'Tasks and key milestones',
      icon: Clock,
      tint: 'warning',
    },
    {
      label: 'Overdue action items',
      value: data.counts.overdueActions,
      note: 'From meetings',
      icon: ListChecks,
      tint: 'warning',
    },
  ] as const;
  return (
    <section aria-label="Totals">
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((t) => (
          <li key={t.label} className={statTileFrame}>
            <StatTileBody {...t} />
          </li>
        ))}
      </ul>
    </section>
  );
}

const th = 'py-2 pr-3 font-medium';
const num = 'tabular py-2 pr-3 text-right';
const late = (n: number) => cn(num, n > 0 && 'font-semibold text-warning');

function Projects({ projects }: { projects: DeliveryOversight['projects'] }) {
  return (
    <Card aria-labelledby="watch-projects">
      <CardHeader
        titleId="watch-projects"
        title="Projects"
        description="Running projects, red first, then amber, then the most overdue."
      />
      <CardBody className="overflow-x-auto">
        {projects.length === 0 ? (
          <p className="text-sm text-ink-muted">No running projects.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs text-ink-muted">
              <tr>
                <th scope="col" className={th}>
                  Project
                </th>
                <th scope="col" className={th}>
                  Health
                </th>
                <th scope="col" className={cn(th, 'text-right')}>
                  Done
                </th>
                <th scope="col" className={cn(th, 'text-right')}>
                  Overdue tasks
                </th>
                <th scope="col" className={cn(th, 'text-right')}>
                  Overdue milestones
                </th>
                <th scope="col" className={th}>
                  Ends
                </th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id} className="border-b border-border last:border-0">
                  <th scope="row" className="py-2 pr-3 font-normal">
                    <Link
                      to="/projects/$id"
                      params={{ id: p.id }}
                      className="font-medium text-ink underline-offset-4 hover:text-primary hover:underline"
                    >
                      <span className="mr-2 font-mono text-xs text-ink-muted">
                        {p.code}
                      </span>
                      {p.name}
                    </Link>
                    <p className="text-xs text-ink-muted">
                      {holder(p.owner)} · {PROJECT_STATUS[p.status].label}
                      {p.partsWithoutLead > 0 &&
                        ` · ${plural(p.partsWithoutLead, 'part')} with no lead`}
                    </p>
                  </th>
                  <td className="py-2 pr-3">
                    <HealthBadge health={p.health} />
                  </td>
                  <td className={num}>
                    {p.progress === null ? '—' : `${p.progress}%`}
                  </td>
                  <td className={late(p.overdueTasks)}>{p.overdueTasks}</td>
                  <td className={late(p.overdueMilestones)}>
                    {p.overdueMilestones}
                  </td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    {p.endDate ? formatDate(p.endDate) : '—'}
                    {p.pastEnd && (
                      <Badge tone="danger" className="ml-2">
                        Past end
                      </Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardBody>
    </Card>
  );
}

function Departments({
  departments,
}: {
  departments: DeliveryOversight['departments'];
}) {
  if (departments.length === 0) return null;
  return (
    <Card aria-labelledby="watch-departments">
      <CardHeader
        titleId="watch-departments"
        title="By department"
        description="Each department’s parts of running projects, and the meeting action items its people hold. Most overdue first."
      />
      <CardBody className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border text-xs text-ink-muted">
            <tr>
              <th scope="col" className={th}>
                Department
              </th>
              <th scope="col" className={cn(th, 'text-right')}>
                Project parts
              </th>
              <th scope="col" className={cn(th, 'text-right')}>
                Open tasks
              </th>
              <th scope="col" className={cn(th, 'text-right')}>
                Overdue tasks
              </th>
              <th scope="col" className={cn(th, 'text-right')}>
                Overdue milestones
              </th>
              <th scope="col" className={cn(th, 'text-right')}>
                Open action items
              </th>
              <th scope="col" className={cn(th, 'text-right')}>
                Overdue action items
              </th>
            </tr>
          </thead>
          <tbody>
            {departments.map((d) => (
              <tr
                key={d.id ?? 'none'}
                className="border-b border-border last:border-0"
              >
                <th scope="row" className="py-2 pr-3 font-normal text-ink">
                  {d.name}
                  {d.partsWithoutLead > 0 && (
                    <p className="text-xs text-warning">
                      {plural(d.partsWithoutLead, 'part')} with no lead
                    </p>
                  )}
                </th>
                <td className={num}>{d.parts}</td>
                <td className={num}>{d.openTasks}</td>
                <td className={late(d.overdueTasks)}>{d.overdueTasks}</td>
                <td className={late(d.overdueMilestones)}>
                  {d.overdueMilestones}
                </td>
                <td className={num}>{d.openActions}</td>
                <td className={late(d.overdueActions)}>{d.overdueActions}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardBody>
    </Card>
  );
}

const KIND_WORD = {
  PROJECT_TASK: 'Project task',
  PROJECT_MILESTONE: 'Key milestone',
  MEETING_ACTION: 'Action item',
} as const;

const ESCALATED_WORD = {
  LEAD: 'Passed to its lead',
  OFFICE: 'Passed to the Strategy Office',
} as const;

function Overdue({ overdue }: { overdue: DeliveryOversight['overdue'] }) {
  const [all, setAll] = useState(false);
  const items = all ? overdue.items : overdue.items.slice(0, FIRST);
  return (
    <Card aria-labelledby="watch-overdue">
      <CardHeader
        titleId="watch-overdue"
        title={`Overdue · ${overdue.total}`}
        description="Project tasks, key milestones and meeting action items past their date, longest overdue first."
      />
      <CardBody className="pt-3">
        {overdue.total === 0 ? (
          <p className="text-sm text-ink-muted">Nothing overdue.</p>
        ) : (
          <ul className="divide-y divide-border">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 py-2.5"
              >
                <div className="min-w-0">
                  {item.from.kind === 'PROJECT' ? (
                    <Link
                      to="/projects/$id"
                      params={{ id: item.from.id }}
                      className="font-medium text-ink underline-offset-4 hover:text-primary hover:underline"
                    >
                      {item.title}
                    </Link>
                  ) : (
                    <Link
                      to="/meetings/$id"
                      params={{ id: item.from.id }}
                      className="font-medium text-ink underline-offset-4 hover:text-primary hover:underline"
                    >
                      {item.title}
                    </Link>
                  )}
                  <p className="text-xs text-ink-muted">
                    {KIND_WORD[item.kind]} of {item.from.label}
                    {item.department && ` · ${item.department}`}
                    {item.dueDateMoves > 0 &&
                      ` · date moved ${item.dueDateMoves === 1 ? 'once' : `${item.dueDateMoves} times`}`}
                  </p>
                </div>
                <div className="flex items-center gap-3 text-sm">
                  <span className="text-ink-muted">{holder(item.holder)}</span>
                  {item.escalated !== 'NONE' && (
                    <Badge
                      tone={item.escalated === 'OFFICE' ? 'danger' : 'info'}
                    >
                      {ESCALATED_WORD[item.escalated]}
                    </Badge>
                  )}
                  <Badge tone="warning">{item.detail}</Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
        {overdue.items.length > FIRST && (
          <Button variant="link" className="mt-3" onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${overdue.items.length}`}
          </Button>
        )}
        {all && overdue.total > overdue.items.length && (
          <p className="mt-2 text-xs text-ink-muted">
            Showing the first {overdue.items.length} of {overdue.total}.
          </p>
        )}
      </CardBody>
    </Card>
  );
}

function People({ people }: { people: DeliveryOversight['people'] }) {
  if (people.length === 0) return null;
  return (
    <Card aria-labelledby="watch-people">
      <CardHeader
        titleId="watch-people"
        title="Who to follow up with"
        description="The people with the most overdue project work and action items."
      />
      <CardBody className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border text-xs text-ink-muted">
            <tr>
              <th scope="col" className={th}>
                Person
              </th>
              <th scope="col" className={cn(th, 'text-right')}>
                Overdue
              </th>
              <th scope="col" className={cn(th, 'text-right')}>
                Open in all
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
                  {holder(p)}
                </th>
                <td className={late(p.overdue)}>{p.overdue}</td>
                <td className={num}>{p.open}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardBody>
    </Card>
  );
}

function Meetings({
  meetings,
}: {
  meetings: NonNullable<DeliveryOversight['meetings']>;
}) {
  return (
    <Card aria-labelledby="watch-meetings">
      <CardHeader
        titleId="watch-meetings"
        title="Meetings"
        description="From the register of every meeting."
        action={
          <Link
            to="/meetings"
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Open the register
          </Link>
        }
      />
      <CardBody>
        <ul className="flex flex-col gap-2 text-sm">
          <li className="flex items-center gap-2">
            <CalendarClock
              aria-hidden="true"
              className="size-4 text-ink-muted"
            />
            {plural(meetings.upcoming, 'meeting')} scheduled in the next 14 days
          </li>
          <li
            className={cn(
              'flex items-center gap-2',
              meetings.withoutMinutes > 0 && 'text-warning',
            )}
          >
            <ListChecks aria-hidden="true" className="size-4" />
            {plural(meetings.withoutMinutes, 'meeting')} in the last 90 days
            with no minutes recorded
          </li>
          {meetings.confidentialOverdue > 0 && (
            <li className="flex items-center gap-2">
              <Lock aria-hidden="true" className="size-4 text-ink-muted" />
              {plural(meetings.confidentialOverdue, 'action item')} overdue in
              confidential meetings, not listed above
            </li>
          )}
        </ul>
      </CardBody>
    </Card>
  );
}
