import {
  type InitiativeDetail,
  type InviteeRef,
  type Member,
  STRATEGY_EDITOR_ROLES,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { type KeyboardEvent, useId, useState } from 'react';
import { useSession } from '@/auth/use-auth';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form';
import { Skeleton } from '@/components/ui/states';
import { hasAnyRole } from '@/lib/access';
import { request } from '@/lib/api/client';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useApiQuery } from '@/lib/api/query';
import {
  inviteeName,
  inviteeValue,
  personValue,
  splitPerson,
} from '@/lib/assignee';
import type { SaveTracker } from './save-tracker';
import type { PlanItems } from './use-plan-items';

type Task = InitiativeDetail['milestones'][number]['tasks'][number];

const messageOf = (caught: unknown) =>
  caught instanceof Error && !(caught instanceof ApiError)
    ? caught.message
    : errorMessage(caught);

/**
 * The tasks under each initiative, each with the person accountable for it
 * and a due date: the timeline, and who answers for it. The Strategy Office
 * sees every initiative; everyone else, those they own or sponsor.
 */
export function TasksPanel({
  planEndDate,
  word,
  items,
  tracker,
}: {
  planEndDate: string;
  word: string;
  items: PlanItems;
  tracker: SaveTracker;
}) {
  const session = useSession();
  const editor = hasAnyRole(session, STRATEGY_EDITOR_ROLES);
  const me = session.membership.id;
  const members = useApiQuery('listMembers', { query: { pageSize: 50 } });
  // People invited who have not joined yet can be given tasks too (ADR-040).
  const invitees = useApiQuery('listInvitees', { query: {} });
  const canManage = (i: InitiativeDetail) =>
    editor || i.owner?.membershipId === me || i.sponsor?.membershipId === me;
  const shown = items.initiatives.filter(
    (i) => i.status !== 'CANCELLED' && i.status !== 'CLOSED' && canManage(i),
  );

  if (members.isPending) return <Skeleton className="h-64" />;
  if (shown.length === 0) {
    return (
      <Alert tone="info">
        {editor
          ? `Tasks belong to ${word.toLowerCase()}s. Add some on the ${word}s tab first.`
          : `You have no ${word.toLowerCase()}s to plan yet. Add one on the ${word}s tab, or ask to be made the owner of one.`}
      </Alert>
    );
  }

  const people: People = {
    members: members.data?.items ?? [],
    invitees: invitees.data ?? [],
  };
  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader
          title="Tasks: who does what, by when"
          description={`Break each ${word.toLowerCase()} into tasks for the people doing the work. Give every task an owner and a due date: that sets the timeline and makes it clear who is accountable.${editor ? '' : ` Shown: the ${word.toLowerCase()}s you own or sponsor.`}`}
        />
        <CardBody className="pt-0">
          <p className="text-sm text-ink-muted">
            People you have invited who have not joined yet are in the owner
            list too: they are emailed the task, and it is theirs once they
            join.
          </p>
        </CardBody>
      </Card>
      {members.error && (
        <Alert tone="danger">
          People could not be loaded: {errorMessage(members.error)}
        </Alert>
      )}
      {shown.map((initiative) => (
        <InitiativeTasks
          key={initiative.id}
          initiative={initiative}
          planEndDate={planEndDate}
          people={people}
          tracker={tracker}
        />
      ))}
    </div>
  );
}

function InitiativeTasks({
  initiative,
  planEndDate,
  people,
  tracker,
}: {
  initiative: InitiativeDetail;
  planEndDate: string;
  people: People;
  tracker: SaveTracker;
}) {
  const tasks = initiative.milestones.flatMap((m) => m.tasks);
  const home = initiative.contributesTo.find((c) => c.isPrimary);
  return (
    <Card aria-labelledby={`initiative-${initiative.id}`}>
      <CardBody className="flex flex-col gap-3">
        <div>
          {home && (
            <p className="text-xs text-ink-muted">
              {home.code} · {home.title}
            </p>
          )}
          <h2
            id={`initiative-${initiative.id}`}
            className="font-semibold text-ink"
          >
            <span className="mr-2 font-mono text-xs text-ink-muted">
              {initiative.code}
            </span>
            {initiative.title}
          </h2>
        </div>
        {tasks.length > 0 && (
          <ul className="flex flex-col gap-2">
            {tasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                people={people}
                tracker={tracker}
              />
            ))}
          </ul>
        )}
        <NewTask
          initiative={initiative}
          planEndDate={planEndDate}
          people={people}
          tracker={tracker}
        />
      </CardBody>
    </Card>
  );
}

/** Who can be given a task: members, and people invited not joined yet. */
interface People {
  members: Member[];
  invitees: { invitationId: string; name: string | null; email: string }[];
}

/** Owner, start and due date, side by side with the task name. */
function OwnerAndDate({
  ids,
  name,
  people,
  assigneeId,
  currentInvitee,
  startDate,
  dueDate,
  onAssignee,
  onStartDate,
  onDueDate,
  onKeyDown,
}: {
  ids: string;
  name: string;
  people: People;
  /** A membership id, `invitation:<id>`, or "" for nobody. */
  assigneeId: string;
  /** Someone invited who holds the task now (kept listed if expired). */
  currentInvitee?: InviteeRef | null;
  /** Optional (slice 56g): with the due date it shows how long the task runs. */
  startDate: string;
  dueDate: string;
  onAssignee: (id: string) => void;
  onStartDate: (date: string) => void;
  onDueDate: (date: string) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const invitees = people.invitees;
  const expiredInvitee =
    currentInvitee &&
    !invitees.some((i) => i.invitationId === currentInvitee.invitationId)
      ? currentInvitee
      : null;
  return (
    <>
      <label htmlFor={`${ids}-owner`} className="sr-only">
        Owner of {name}
      </label>
      <Select
        id={`${ids}-owner`}
        value={assigneeId}
        className="w-48"
        onChange={(e) => onAssignee(e.target.value)}
      >
        <option value="">No owner yet</option>
        {people.members.map((p) => (
          <option key={p.membershipId} value={p.membershipId}>
            {p.name}
          </option>
        ))}
        {(invitees.length > 0 || expiredInvitee) && (
          <optgroup label="Invited, not joined yet">
            {invitees.map((i) => (
              <option key={i.invitationId} value={inviteeValue(i.invitationId)}>
                {inviteeName(i)} (invited)
              </option>
            ))}
            {expiredInvitee && (
              <option value={inviteeValue(expiredInvitee.invitationId)}>
                {inviteeName(expiredInvitee)} (invitation expired)
              </option>
            )}
          </optgroup>
        )}
      </Select>
      <label htmlFor={`${ids}-start`} className="sr-only">
        Start date of {name}
      </label>
      <Input
        id={`${ids}-start`}
        type="date"
        title="Starts (optional)"
        value={startDate}
        className="w-40"
        onKeyDown={onKeyDown}
        onChange={(e) => onStartDate(e.target.value)}
      />
      <label htmlFor={`${ids}-due`} className="sr-only">
        Due date of {name}
      </label>
      <Input
        id={`${ids}-due`}
        type="date"
        title="Due"
        value={dueDate}
        className="w-40"
        onKeyDown={onKeyDown}
        onChange={(e) => onDueDate(e.target.value)}
      />
    </>
  );
}

function TaskRow({
  task,
  people,
  tracker,
}: {
  task: Task;
  people: People;
  tracker: SaveTracker;
}) {
  const ids = useId();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(task.title);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await tracker.track(
        (async () => {
          await work();
          await queryClient.invalidateQueries();
        })(),
      );
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };
  const update = (body: {
    title?: string;
    assigneeId?: string | null;
    assigneeInvitationId?: string | null;
    startDate?: string | null;
    dueDate?: string | null;
  }) => save(() => request('updateTask', { params: { id: task.id }, body }));

  const missing = [
    !task.assignee && !task.invitee && 'no owner',
    !task.dueDate && 'no due date',
  ].filter(Boolean);

  return (
    <li className="flex flex-col gap-1" aria-busy={busy || undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`${ids}-title`} className="sr-only">
          Task
        </label>
        <Input
          id={`${ids}-title`}
          value={title}
          maxLength={200}
          className="min-w-48 flex-1"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => {
            const next = title.trim();
            if (next.length >= 2 && next !== task.title)
              void update({ title: next });
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
        />
        <OwnerAndDate
          ids={ids}
          name={task.title}
          people={people}
          assigneeId={personValue(task.assignee, task.invitee) ?? ''}
          currentInvitee={task.invitee}
          startDate={task.startDate ?? ''}
          dueDate={task.dueDate ?? ''}
          onAssignee={(value) => {
            const person = splitPerson(value);
            void update({
              assigneeId: person.memberId,
              assigneeInvitationId: person.invitationId,
            });
          }}
          onStartDate={(date) => void update({ startDate: date || null })}
          onDueDate={(date) => void update({ dueDate: date || null })}
        />
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Remove ${task.title}`}
          onClick={() =>
            void save(() => request('deleteTask', { params: { id: task.id } }))
          }
        >
          <X />
        </Button>
      </div>
      {missing.length > 0 && (
        <p className="text-xs text-warning">
          {task.title}: {missing.join(' and ')} yet.
        </p>
      )}
      {task.invitee && (
        <p className="text-xs text-ink-muted">
          {task.invitee.expired
            ? `${inviteeName(task.invitee)}'s invitation has expired: invite them again and the task follows.`
            : `${inviteeName(task.invitee)} has been emailed this task and gets it on joining.`}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </li>
  );
}

function NewTask({
  initiative,
  planEndDate,
  people,
  tracker,
}: {
  initiative: InitiativeDetail;
  planEndDate: string;
  people: People;
  tracker: SaveTracker;
}) {
  const ids = useId();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = title.trim().length >= 2;
  const name = 'the new task';

  const add = async () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await tracker.track(
        (async () => {
          // Tasks sit in a milestone: the first task starts one.
          let milestoneId = initiative.milestones[0]?.id;
          if (!milestoneId) {
            const detail = await request('addMilestone', {
              params: { id: initiative.id },
              body: {
                title: 'Delivery',
                weight: 1,
                baselineDate: dueDate || planEndDate,
              },
            });
            milestoneId = detail.milestones[0]!.id;
          }
          await request('addTask', {
            params: { id: milestoneId },
            body: {
              title: title.trim(),
              assigneeId: splitPerson(assigneeId).memberId,
              assigneeInvitationId: splitPerson(assigneeId).invitationId,
              startDate: startDate || null,
              dueDate: dueDate || null,
            },
          });
          await queryClient.invalidateQueries();
        })(),
      );
      setTitle('');
      setStartDate('');
      setDueDate('');
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    void add();
  };

  return (
    <div className="flex flex-col gap-1">
      <fieldset className="flex flex-wrap items-center gap-2">
        <legend className="sr-only">Add a task to {initiative.title}</legend>
        <label htmlFor={`${ids}-title`} className="sr-only">
          New task for {initiative.title}
        </label>
        <Input
          id={`${ids}-title`}
          value={title}
          maxLength={200}
          placeholder="New task, e.g. Draft the project charter"
          className="min-w-48 flex-1"
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <OwnerAndDate
          ids={ids}
          name={name}
          people={people}
          assigneeId={assigneeId}
          startDate={startDate}
          dueDate={dueDate}
          onAssignee={setAssigneeId}
          onStartDate={setStartDate}
          onDueDate={setDueDate}
          onKeyDown={onKeyDown}
        />
        <Button
          variant="secondary"
          loading={busy}
          disabled={!ready}
          onClick={() => void add()}
        >
          <Plus aria-hidden="true" />
          Add task
        </Button>
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
