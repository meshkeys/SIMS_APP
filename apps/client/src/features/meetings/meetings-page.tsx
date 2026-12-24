import {
  MEETING_REGISTER_ROLES,
  type MeetingRegisterItem,
} from '@sims/contracts';
import { Link } from '@tanstack/react-router';
import { CalendarPlus, FileSpreadsheet, Lock } from 'lucide-react';
import { useState } from 'react';
import { useSession } from '@/auth/use-auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { hasAnyRole } from '@/lib/access';
import { useApiQuery } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import { formatDate, plural } from '@/lib/format';
import { MEETING_STATUS, meetingTimes, todayIso } from './labels';
import { MeetingList, ScheduleMeetingDialog } from './meetings';

/**
 * Every meeting the caller is part of (ADR-049): those they chair, scheduled
 * or attend, or hold an action item from. The Strategy Office also keeps the
 * register of all meetings.
 */
export function MeetingsPage() {
  const keepsRegister = hasAnyRole(useSession(), MEETING_REGISTER_ROLES);
  const [view, setView] = useState<'mine' | 'all'>('mine');
  const [scheduling, setScheduling] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="My work"
        title="Meeting Management Office (MMO)"
        description="Committees, reviews and any other meeting you are part of: those you chair, scheduled or attend, or hold an action item from. The Strategy Office keeps a register of all meetings and reads those not marked confidential."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/meetings/bulk"
              className="inline-flex h-10 items-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-muted"
            >
              <FileSpreadsheet aria-hidden="true" className="size-4" />
              Upload meetings sheet
            </Link>
            <Button onClick={() => setScheduling(true)}>
              <CalendarPlus aria-hidden="true" />
              Schedule a meeting
            </Button>
          </div>
        }
      />
      {keepsRegister && (
        <fieldset className="inline-flex w-fit rounded-md border border-border bg-surface p-1">
          <legend className="sr-only">Which meetings</legend>
          {(
            [
              ['mine', 'Your meetings'],
              ['all', 'All meetings'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => setView(key)}
              className={cn(
                'rounded px-4 py-1.5 text-sm font-medium',
                view === key
                  ? 'bg-sidebar text-white dark:bg-sidebar-active'
                  : 'text-ink-muted hover:text-ink',
              )}
            >
              {label}
            </button>
          ))}
        </fieldset>
      )}
      {view === 'all' && keepsRegister ? <Register /> : <Mine />}
      {scheduling && (
        <ScheduleMeetingDialog onClose={() => setScheduling(false)} />
      )}
    </div>
  );
}

function Mine() {
  const meetings = useApiQuery('listMeetings', { query: {} });
  const today = todayIso();
  const items = meetings.data?.items ?? [];
  // Coming up: soonest first. Past and cancelled: latest first.
  const upcoming = items
    .filter((m) => m.status === 'SCHEDULED' && m.meetingDate >= today)
    .reverse();
  const past = items.filter((m) => !upcoming.includes(m));

  if (meetings.isPending) return <Skeleton className="h-48" />;
  if (meetings.isError)
    return (
      <Card>
        <ErrorState
          error={meetings.error}
          onRetry={() => void meetings.refetch()}
          title="Your meetings could not be loaded"
        />
      </Card>
    );
  if (items.length === 0)
    return (
      <Card>
        <EmptyState
          title="No meetings yet"
          description="Schedule one for anything: a project review, a committee, a retreat. Pick who attends, then record the minutes and give out action items."
        />
      </Card>
    );
  return (
    <>
      <section aria-labelledby="upcoming" className="flex flex-col gap-3">
        <h2 id="upcoming" className="text-lg font-semibold text-ink">
          Coming up
        </h2>
        {upcoming.length ? (
          <MeetingList items={upcoming} label="Coming up" />
        ) : (
          <p className="text-sm text-ink-muted">
            Nothing scheduled from today on.
          </p>
        )}
      </section>
      {past.length > 0 && (
        <section aria-labelledby="past" className="flex flex-col gap-3">
          <h2 id="past" className="text-lg font-semibold text-ink">
            Held, past and cancelled
          </h2>
          <MeetingList items={past} label="Held, past and cancelled" />
        </section>
      )}
    </>
  );
}

/** The Strategy Office's register of every meeting (ADR-049). */
function Register() {
  const register = useApiQuery('getMeetingRegister', {});
  if (register.isPending) return <Skeleton className="h-48" />;
  if (register.isError)
    return (
      <Card>
        <ErrorState
          error={register.error}
          onRetry={() => void register.refetch()}
          title="The register could not be loaded"
        />
      </Card>
    );
  const items = register.data.items;
  const overdue = items.reduce((n, m) => n + m.overdueActions, 0);
  return (
    <section aria-labelledby="register" className="flex flex-col gap-3">
      <div>
        <h2 id="register" className="text-lg font-semibold text-ink">
          All meetings
        </h2>
        <p className="text-sm text-ink-muted">
          Every meeting in the organisation, latest first
          {overdue > 0 && `, with ${plural(overdue, 'overdue action item')}`}.
          You can read those not marked confidential; only their chair and
          whoever scheduled them change them.
        </p>
      </div>
      {items.length === 0 ? (
        <Card>
          <EmptyState
            title="No meetings yet"
            description="Meetings appear here as soon as anyone schedules one."
          />
        </Card>
      ) : (
        <Card>
          <CardBody className="p-0">
            <ul className="divide-y divide-border" aria-label="All meetings">
              {items.map((m) => (
                <RegisterRow key={m.id} meeting={m} />
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
    </section>
  );
}

function RegisterRow({ meeting }: { meeting: MeetingRegisterItem }) {
  const status = MEETING_STATUS[meeting.status];
  const body = (
    <>
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 font-medium text-ink">
          {meeting.confidential && (
            <Lock aria-hidden="true" className="size-3.5 text-ink-muted" />
          )}
          {meeting.title}
        </p>
        <p className="text-sm text-ink-muted">
          {[
            [
              formatDate(meeting.meetingDate),
              meetingTimes(meeting.startTime, meeting.endTime),
            ]
              .filter(Boolean)
              .join(' · '),
            meeting.chair ? `chaired by ${meeting.chair.name}` : null,
            meeting.createdBy &&
            meeting.createdBy.membershipId !== meeting.chair?.membershipId
              ? `scheduled by ${meeting.createdBy.name}`
              : null,
            meeting.project?.code,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-ink-muted">
        <span>{plural(meeting.attendees, 'attendee')}</span>
        {meeting.actions.total > 0 && (
          <span>
            {meeting.actions.open > 0
              ? `${meeting.actions.open} of ${plural(meeting.actions.total, 'action')} open`
              : `${plural(meeting.actions.total, 'action')}, all done`}
          </span>
        )}
        {meeting.overdueActions > 0 && (
          <Badge tone="danger">{meeting.overdueActions} overdue</Badge>
        )}
        <span>{meeting.hasMinutes ? 'Minutes recorded' : 'No minutes'}</span>
        {meeting.confidential && <Badge tone="warning">Confidential</Badge>}
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
    </>
  );
  const row =
    'flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between';
  return (
    <li>
      {meeting.canOpen ? (
        <Link
          to="/meetings/$id"
          params={{ id: meeting.id }}
          className={cn(row, 'hover:bg-surface-muted')}
        >
          {body}
        </Link>
      ) : (
        <div className={row}>{body}</div>
      )}
    </li>
  );
}
