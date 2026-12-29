import {
  type ProjectDetail,
  ProjectStatus,
  type ProjectTaskView,
  TaskStatus,
  type WorkstreamView,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { FileSpreadsheet, Flag, Pencil, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { BackLink } from '@/components/ui/back-link';
import { Alert } from '@/components/ui/alert';
import { Badge, HealthBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Meter } from '@/components/ui/meter';
import { PeoplePicker } from '@/components/ui/people-picker';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { errorMessage } from '@/lib/api/errors';
import { apiKey, useApiMutation, useApiQuery } from '@/lib/api/query';
import { personValue, splitPerson } from '@/lib/assignee';
import { ResponseNote } from '@/components/ui/response-note';
import {
  MoveDueDateButton,
  MoveDueDateDialog,
} from '@/components/ui/move-due-date';
import { movedNote } from '@/lib/moved-note';
import { cn } from '@/lib/cn';
import { formatDate, formatPercent } from '@/lib/format';
import { holderLabel, holderName, PROJECT_STATUS, TASK_STATUS } from './labels';
import { ProjectMeetingsSection } from '../meetings/meetings';
import { ProjectBudgetSection } from './project-budget';
import { ApproverPicker } from './approver-picker';

/** Keeps the page and the list in step after a change. */
function useApplyProject(id: string) {
  const queryClient = useQueryClient();
  return async (detail: ProjectDetail) => {
    queryClient.setQueryData(apiKey('getProject', { params: { id } }), detail);
    await queryClient.invalidateQueries({ queryKey: ['listProjects'] });
    await queryClient.invalidateQueries({ queryKey: ['getMyWork'] });
  };
}

const route = getRouteApi('/app/projects/$id');

export function ProjectPage() {
  const { id } = route.useParams();
  const project = useApiQuery('getProject', { params: { id } });

  if (project.isPending) {
    return (
      <div className="flex flex-col gap-6">
        <output className="sr-only">Loading the project…</output>
        <Skeleton className="h-28" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (project.isError) {
    return (
      <Card>
        <ErrorState
          error={project.error}
          onRetry={() => void project.refetch()}
          title="This project could not be opened"
        />
      </Card>
    );
  }
  return <Project project={project.data} />;
}

function Project({ project }: { project: ProjectDetail }) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [adding, setAdding] = useState(false);
  const status = PROJECT_STATUS[project.status];
  const owner = holderName(project.owner, project.ownerInvitee);
  useEffect(() => {
    document.title = `${project.code} · ${project.name} · SIMS`;
  }, [project.code, project.name]);

  return (
    <div className="flex flex-col gap-6">
      <BackLink to="/projects">Back to projects</BackLink>
      <header className="rounded-card bg-sidebar p-6 text-white shadow-card">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-[0.12em] text-gold uppercase">
              Project · {project.code}
            </p>
            <h1 className="mt-1.5 text-2xl font-semibold md:text-3xl">
              {project.name}
            </h1>
            {project.description && (
              <p className="mt-2 max-w-3xl text-sm text-sidebar-text">
                {project.description}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Badge tone={status.tone}>{status.label}</Badge>
              <HealthBadge health={project.health} />
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {project.can.plan && (
              <Link
                to="/projects/$id/bulk"
                params={{ id: project.id }}
                className="inline-flex h-10 items-center gap-2 rounded-md border border-white/20 bg-white/10 px-4 text-sm font-medium text-white hover:bg-white/15"
              >
                <FileSpreadsheet aria-hidden="true" className="size-4" />
                Bulk upload
              </Link>
            )}
            {project.can.edit && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                <Pencil aria-hidden="true" />
                Edit
              </Button>
            )}
            {project.can.remove && (
              <Button
                variant="ghost"
                className="text-white hover:bg-white/10"
                aria-label="Delete project"
                onClick={() => setDeleting(true)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
        <dl className="mt-6 grid gap-4 border-t border-white/10 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Fact label="Owner" value={owner ?? 'Not given yet'} />
          <Fact label="Sponsor" value={project.sponsor?.name ?? 'None'} />
          <Fact
            label="Approver"
            value={project.approver?.name ?? 'MD/CEO (none named)'}
          />
          <Fact
            label="Created by"
            value={project.createdBy?.name ?? 'Not recorded'}
          />
          <Fact
            label="Dates"
            value={
              project.startDate || project.endDate
                ? `${project.startDate ? formatDate(project.startDate) : '…'} – ${project.endDate ? formatDate(project.endDate) : '…'}`
                : 'Not set'
            }
          />
          <Fact
            label="Tasks"
            value={`${project.tasks.done} of ${project.tasks.total} done${project.tasks.overdue ? ` · ${project.tasks.overdue} overdue` : ''}`}
          />
          <div>
            <dt className="text-xs tracking-wide text-sidebar-muted uppercase">
              Progress
            </dt>
            <dd className="mt-1 flex items-center gap-2">
              <span className="tabular font-semibold">
                {formatPercent(project.progress)}
              </span>
              <Meter
                value={project.progress}
                label="Project progress"
                tone="impact"
                className="flex-1"
              />
            </dd>
          </div>
        </dl>
      </header>

      <section aria-labelledby="workstreams" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="workstreams" className="text-lg font-semibold text-ink">
              Workstreams
            </h2>
            <p className="text-sm text-ink-muted">
              A part per department or team, each with its lead and tasks.
            </p>
          </div>
          {project.can.plan && (
            <Button variant="secondary" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              Add workstream
            </Button>
          )}
        </div>
        {project.workstreams.length === 0 ? (
          <Card>
            <EmptyState
              title="No workstreams yet"
              description={
                project.can.plan
                  ? 'Add a workstream for each department taking part, or upload them all with their tasks from one sheet (Bulk upload).'
                  : 'The project’s owner adds a workstream for each department taking part.'
              }
            />
          </Card>
        ) : (
          project.workstreams.map((workstream) => (
            <Workstream
              key={workstream.id}
              project={project}
              workstream={workstream}
            />
          ))
        )}
      </section>

      <ProjectMeetingsSection project={project} />

      <ProjectBudgetSection projectId={project.id} />

      {editing && (
        <EditProjectDialog
          project={project}
          onClose={() => setEditing(false)}
        />
      )}
      {deleting && (
        <DeleteProjectDialog
          project={project}
          onClose={() => setDeleting(false)}
        />
      )}
      {adding && (
        <WorkstreamDialog project={project} onClose={() => setAdding(false)} />
      )}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs tracking-wide text-sidebar-muted uppercase">
        {label}
      </dt>
      <dd className="mt-1 truncate font-medium">{value}</dd>
    </div>
  );
}

function Workstream({
  project,
  workstream,
}: {
  project: ProjectDetail;
  workstream: WorkstreamView;
}) {
  const apply = useApplyProject(project.id);
  const [editing, setEditing] = useState(false);
  const [task, setTask] = useState<ProjectTaskView | 'new' | null>(null);
  const remove = useApiMutation('deleteWorkstream', { onSuccess: apply });
  const titleId = `ws-${workstream.id}`;
  return (
    <Card aria-labelledby={titleId}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h3 id={titleId} className="text-base font-semibold text-ink">
            {workstream.name}
          </h3>
          <p className="mt-0.5 text-sm text-ink-muted">
            {workstream.lead ? `Led by ${workstream.lead.name}` : 'No lead yet'}
            {workstream.department &&
              workstream.department.name !== workstream.name &&
              ` · ${workstream.department.name}`}
            {` · ${workstream.counts.done} of ${workstream.counts.total} done`}
            {workstream.counts.overdue > 0 && (
              <span className="text-danger">
                {` · ${workstream.counts.overdue} overdue`}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Meter
            value={workstream.progress}
            label={`Progress, ${workstream.name}`}
            className="w-28"
          />
          <span className="tabular w-11 text-right text-sm text-ink">
            {formatPercent(workstream.progress)}
          </span>
          {workstream.can.manageTasks && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setTask('new')}
            >
              <Plus aria-hidden="true" />
              Add task
            </Button>
          )}
          {workstream.can.edit && (
            <>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Edit ${workstream.name}`}
                onClick={() => setEditing(true)}
              >
                <Pencil />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${workstream.name}`}
                loading={remove.isPending}
                disabled={workstream.tasks.length > 0}
                title={
                  workstream.tasks.length > 0
                    ? 'Move or remove its tasks first'
                    : undefined
                }
                onClick={() => remove.mutate({ params: { id: workstream.id } })}
              >
                {!remove.isPending && <Trash2 />}
              </Button>
            </>
          )}
        </div>
      </header>
      {remove.error && (
        <Alert tone="danger" className="mx-5 mt-3">
          {errorMessage(remove.error)}
        </Alert>
      )}
      {workstream.tasks.length === 0 ? (
        <p className="px-5 py-4 text-sm text-ink-muted">No tasks yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {workstream.tasks.map((t) => (
            <TaskRow
              key={t.id}
              projectId={project.id}
              task={t}
              onEdit={() => setTask(t)}
            />
          ))}
        </ul>
      )}
      {editing && (
        <WorkstreamDialog
          project={project}
          workstream={workstream}
          onClose={() => setEditing(false)}
        />
      )}
      {task && (
        <TaskDialog
          project={project}
          workstream={workstream}
          task={task === 'new' ? null : task}
          onClose={() => setTask(null)}
        />
      )}
    </Card>
  );
}

function TaskRow({
  projectId,
  task,
  onEdit,
}: {
  projectId: string;
  task: ProjectTaskView;
  onEdit: () => void;
}) {
  const apply = useApplyProject(projectId);
  const update = useApiMutation('updateProjectTask', { onSuccess: apply });
  const respond = useApiMutation('setProjectTaskResponse', {
    onSuccess: apply,
  });
  const holder = holderLabel(task.assignee, task.invitee);
  const status = TASK_STATUS[task.status];
  const [moving, setMoving] = useState(false);
  const moved = movedNote(task);
  return (
    <li className="flex flex-col gap-1 px-5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p
            className={cn(
              'flex items-center gap-1.5 font-medium text-ink',
              task.status === 'DONE' && 'text-ink-muted line-through',
            )}
          >
            {task.isMilestone && (
              <Flag
                aria-label="Key milestone"
                className="size-3.5 shrink-0 text-impact"
              />
            )}
            {task.title}
          </p>
          <p className="text-xs text-ink-muted">
            {holder ?? 'Not given to anyone'}
            {task.dueDate && (
              <span className={cn(task.overdue && 'font-medium text-danger')}>
                {` · due ${formatDate(task.dueDate)}`}
                {task.overdue && ' · overdue'}
              </span>
            )}
            {moved && ` · ${moved}`}
            {task.notes && ` · ${task.notes}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {task.can.status ? (
            <Select
              aria-label={`Status of ${task.title}`}
              value={task.status}
              disabled={update.isPending}
              className="h-8 w-auto"
              onChange={(e) =>
                update.mutate({
                  params: { id: task.id },
                  body: { status: e.target.value as TaskStatus },
                })
              }
            >
              {Object.values(TaskStatus).map((s) => (
                <option key={s} value={s}>
                  {TASK_STATUS[s].label}
                </option>
              ))}
            </Select>
          ) : (
            <Badge tone={status.tone}>{status.label}</Badge>
          )}
          {task.can.edit && (
            <MoveDueDateButton
              title={task.title}
              onClick={() => setMoving(true)}
            />
          )}
          {task.can.edit && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Edit task ${task.title}`}
              onClick={onEdit}
            >
              <Pencil />
            </Button>
          )}
        </div>
      </div>
      {update.error && !moving && (
        <p role="alert" className="text-xs text-danger">
          {errorMessage(update.error)}
        </p>
      )}
      <ResponseNote
        title={task.title}
        response={task.response}
        canRespond={task.can.status}
        pending={respond.isPending}
        error={respond.error}
        onSave={(response, done) =>
          respond.mutate(
            { params: { id: task.id }, body: { response } },
            { onSuccess: done },
          )
        }
      />
      {moving && (
        <MoveDueDateDialog
          title={task.title}
          dueDate={task.dueDate}
          pending={update.isPending}
          error={update.error}
          onClose={() => setMoving(false)}
          onSave={(body) =>
            update.mutate(
              { params: { id: task.id }, body },
              { onSuccess: () => setMoving(false) },
            )
          }
        />
      )}
    </li>
  );
}

function TaskDialog({
  project,
  workstream,
  task,
  onClose,
}: {
  project: ProjectDetail;
  workstream: WorkstreamView;
  task: ProjectTaskView | null;
  onClose: () => void;
}) {
  const apply = useApplyProject(project.id);
  const done = async (detail: ProjectDetail) => {
    await apply(detail);
    onClose();
  };
  const add = useApiMutation('addProjectTask', { onSuccess: done });
  const save = useApiMutation('updateProjectTask', { onSuccess: done });
  const remove = useApiMutation('deleteProjectTask', { onSuccess: done });
  const [title, setTitle] = useState(task?.title ?? '');
  const [who, setWho] = useState<string | null>(
    task ? personValue(task.assignee, task.invitee) : null,
  );
  const [startDate, setStartDate] = useState(task?.startDate ?? '');
  const [dueDate, setDueDate] = useState(task?.dueDate ?? '');
  const [isMilestone, setIsMilestone] = useState(task?.isMilestone ?? false);
  const [notes, setNotes] = useState(task?.notes ?? '');
  const [workstreamId, setWorkstreamId] = useState(workstream.id);
  const error = add.error ?? save.error ?? remove.error;
  // Only to workstreams the caller manages.
  const targets = project.workstreams.filter((w) => w.can.manageTasks);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const person = splitPerson(who);
    const fields = {
      title,
      notes: notes || null,
      assigneeId: person.memberId,
      assigneeInvitationId: person.invitationId,
      startDate: startDate || null,
      dueDate: dueDate || null,
      isMilestone,
    };
    if (task)
      save.mutate({
        params: { id: task.id },
        body: { ...fields, workstreamId },
      });
    else
      add.mutate({
        params: { id: project.id },
        body: { ...fields, workstreamId },
      });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={task ? 'Edit task' : `New task for ${workstream.name}`}
      footer={
        <>
          {task && (
            <Button
              variant="ghost"
              className="mr-auto text-danger"
              loading={remove.isPending}
              onClick={() => remove.mutate({ params: { id: task.id } })}
            >
              Remove task
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="project-task"
            loading={add.isPending || save.isPending}
          >
            {task ? 'Save' : 'Add task'}
          </Button>
        </>
      }
    >
      <form
        id="project-task"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
        <Field label="Task" required>
          {(c) => (
            <Input
              {...c}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          )}
        </Field>
        <PeoplePicker
          label="Given to"
          includeInvited
          hint="Someone invited but not joined yet is emailed the task and gets it when they join."
          value={who}
          onChange={setWho}
          initialPerson={task?.assignee}
          initialInvitee={task?.invitee}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starts">
            {(c) => (
              <Input
                {...c}
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            )}
          </Field>
          <Field label="Due">
            {(c) => (
              <Input
                {...c}
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            )}
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            className="size-4"
            checked={isMilestone}
            onChange={(e) => setIsMilestone(e.target.checked)}
          />
          Key milestone: a date the whole project watches
        </label>
        {task && targets.length > 1 && (
          <Field label="Workstream">
            {(c) => (
              <Select
                {...c}
                value={workstreamId}
                onChange={(e) => setWorkstreamId(e.target.value)}
              >
                {targets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label="Notes">
          {(c) => (
            <Textarea
              {...c}
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

function WorkstreamDialog({
  project,
  workstream,
  onClose,
}: {
  project: ProjectDetail;
  workstream?: WorkstreamView;
  onClose: () => void;
}) {
  const apply = useApplyProject(project.id);
  const done = async (detail: ProjectDetail) => {
    await apply(detail);
    onClose();
  };
  const departments = useApiQuery('listDepartments', {});
  const add = useApiMutation('addWorkstream', { onSuccess: done });
  const save = useApiMutation('updateWorkstream', { onSuccess: done });
  const [departmentId, setDepartmentId] = useState(
    workstream?.department?.id ?? '',
  );
  const [name, setName] = useState(workstream?.name ?? '');
  const [lead, setLead] = useState<string | null>(
    workstream?.lead?.membershipId ?? null,
  );
  const taken = new Set(project.workstreams.map((w) => w.department?.id));
  const error = add.error ?? save.error;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (workstream)
      save.mutate({
        params: { id: workstream.id },
        body: {
          name: name || workstream.name,
          departmentId: departmentId || null,
          leadId: lead,
        },
      });
    else
      add.mutate({
        params: { id: project.id },
        body: {
          name: name || null,
          departmentId: departmentId || null,
          leadId: lead,
        },
      });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={workstream ? `Edit ${workstream.name}` : 'Add a workstream'}
      description="A department’s or team’s part of the project. Its lead manages its tasks."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="workstream"
            loading={add.isPending || save.isPending}
          >
            {workstream ? 'Save' : 'Add workstream'}
          </Button>
        </>
      }
    >
      <form
        id="workstream"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
        <Field
          label="Department"
          hint="From Administration → Departments. Leave empty for a team that is not a department."
        >
          {(c) => (
            <Select
              {...c}
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
            >
              <option value="">No department</option>
              {(departments.data ?? []).map((d) => (
                <option
                  key={d.id}
                  value={d.id}
                  disabled={
                    taken.has(d.id) && d.id !== workstream?.department?.id
                  }
                >
                  {d.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="Name"
          hint={
            departmentId
              ? 'Leave empty to use the department’s name.'
              : undefined
          }
          required={!departmentId}
        >
          {(c) => (
            <Input
              {...c}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={departmentId ? '' : 'e.g. Launch team'}
            />
          )}
        </Field>
        <PeoplePicker
          label="Lead"
          hint="Manages this workstream’s tasks. Must have joined SIMS."
          value={lead}
          onChange={setLead}
          initialPerson={workstream?.lead}
        />
      </form>
    </Dialog>
  );
}

function EditProjectDialog({
  project,
  onClose,
}: {
  project: ProjectDetail;
  onClose: () => void;
}) {
  const apply = useApplyProject(project.id);
  const save = useApiMutation('updateProject', {
    onSuccess: async (detail) => {
      await apply(detail);
      onClose();
    },
  });
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? '');
  const [status, setStatus] = useState<ProjectStatus>(project.status);
  const [startDate, setStartDate] = useState(project.startDate ?? '');
  const [endDate, setEndDate] = useState(project.endDate ?? '');
  const [owner, setOwner] = useState<string | null>(
    personValue(project.owner, project.ownerInvitee),
  );
  const [sponsor, setSponsor] = useState<string | null>(
    project.sponsor?.membershipId ?? null,
  );
  const [approver, setApprover] = useState<string | null>(
    project.approver?.membershipId ?? null,
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const person = splitPerson(owner);
    save.mutate({
      params: { id: project.id },
      body: {
        name,
        description: description || null,
        status,
        startDate: startDate || null,
        endDate: endDate || null,
        ...(project.can.assign
          ? {
              ownerId: person.memberId,
              ownerInvitationId: person.invitationId,
              sponsorId: sponsor,
              approverId: approver,
            }
          : {}),
      },
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Edit ${project.code}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="edit-project" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="edit-project"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        {save.error && <Alert tone="danger">{errorMessage(save.error)}</Alert>}
        <Field label="Name" required>
          {(c) => (
            <Input
              {...c}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label="What it delivers">
          {(c) => (
            <Textarea
              {...c}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          )}
        </Field>
        <Field
          label="Stage"
          hint="Completed and cancelled projects take no more planning until set back to Active."
        >
          {(c) => (
            <Select
              {...c}
              value={status}
              onChange={(e) => setStatus(e.target.value as ProjectStatus)}
            >
              {Object.values(ProjectStatus).map((s) => (
                <option key={s} value={s}>
                  {PROJECT_STATUS[s].label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starts">
            {(c) => (
              <Input
                {...c}
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            )}
          </Field>
          <Field label="Ends">
            {(c) => (
              <Input
                {...c}
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            )}
          </Field>
        </div>
        {project.can.assign && (
          <>
            <PeoplePicker
              label="Owner"
              includeInvited
              value={owner}
              onChange={setOwner}
              initialPerson={project.owner}
              initialInvitee={project.ownerInvitee}
            />
            <PeoplePicker
              label="Sponsor"
              value={sponsor}
              onChange={setSponsor}
              initialPerson={project.sponsor}
            />
            <ApproverPicker
              value={approver}
              onChange={setApprover}
              initialPerson={project.approver}
            />
          </>
        )}
      </form>
    </Dialog>
  );
}

function DeleteProjectDialog({
  project,
  onClose,
}: {
  project: ProjectDetail;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const remove = useApiMutation('deleteProject', {
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['listProjects'] });
      void navigate({ to: '/projects' });
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Delete ${project.code}?`}
      description="Its workstreams and tasks go with it. To keep its history, set it to Cancelled instead."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep it
          </Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() => remove.mutate({ params: { id: project.id } })}
          >
            Delete project
          </Button>
        </>
      }
    >
      <CardBody className="p-0">
        <p className="text-sm text-ink">
          {project.name}: {project.workstreams.length} workstreams,{' '}
          {project.tasks.total} tasks.
        </p>
        {remove.error && (
          <Alert tone="danger" className="mt-3">
            {errorMessage(remove.error)}
          </Alert>
        )}
      </CardBody>
    </Dialog>
  );
}
