import type { ProjectSummary } from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  CalendarClock,
  FolderKanban,
  Plus,
  TriangleAlert,
  CircleCheck,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { STRATEGY_EDITOR_ROLES } from '@sims/contracts';
import { useSession } from '@/auth/use-auth';
import { hasAnyRole } from '@/lib/access';
import { cn } from '@/lib/cn';
import { Alert } from '@/components/ui/alert';
import { Badge, HealthBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/form';
import { Meter } from '@/components/ui/meter';
import { PageHeader } from '@/components/ui/page-header';
import { PeoplePicker } from '@/components/ui/people-picker';
import { StatTileBody } from '@/components/ui/stat-tile';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { statTileFrame } from '@/components/ui/styles';
import { errorMessage } from '@/lib/api/errors';
import { useApiMutation, useApiQuery } from '@/lib/api/query';
import { splitPerson } from '@/lib/assignee';
import { formatDate, formatPercent } from '@/lib/format';
import { holderName, PROJECT_STATUS } from './labels';
import { ApproverPicker } from './approver-picker';

/**
 * Projects (ADR-046): work delivered outside the strategic plan, such as a
 * new business launch, each split into a workstream per department.
 */
export function ProjectsPage() {
  const projects = useApiQuery('listProjects', {});
  const [creating, setCreating] = useState(false);

  if (projects.isPending) {
    return (
      <div className="flex flex-col gap-6">
        <output className="sr-only">Loading projects…</output>
        <Skeleton className="h-8 w-60" />
        <Skeleton className="h-28" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (projects.isError) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Project Management Office (PMO)" />
        <Card>
          <ErrorState
            error={projects.error}
            onRetry={() => void projects.refetch()}
          />
        </Card>
      </div>
    );
  }

  const { items, can } = projects.data;
  const running = items.filter(
    (p) => p.status !== 'COMPLETED' && p.status !== 'CANCELLED',
  );
  const overdue = running.reduce((n, p) => n + p.tasks.overdue, 0);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Delivery"
        title="Project Management Office (PMO)"
        description="Work delivered outside the strategic plan, such as a new business launch. Each project has a part per department, with its lead and tasks. Projects are not counted in the strategy figures."
        actions={
          can.create && (
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden="true" />
              New project
            </Button>
          )
        }
      />

      {items.length === 0 ? (
        <Card>
          <EmptyState
            title="No projects yet"
            description={
              can.create
                ? 'Create a project and give it to its owner. They add a workstream per department, with tasks for each.'
                : 'Projects you own, sponsor, lead a workstream in or have a task in appear here.'
            }
          />
        </Card>
      ) : (
        <>
          <ul
            aria-label="Projects at a glance"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            <li className={statTileFrame}>
              <StatTileBody
                label="Running"
                value={running.length}
                note={`of ${items.length} ${items.length === 1 ? 'project' : 'projects'}`}
                icon={FolderKanban}
                tint="primary"
              />
            </li>
            <li className={statTileFrame}>
              <StatTileBody
                label="Delayed"
                value={running.filter((p) => p.health === 'RED').length}
                note="a key milestone or the end date missed"
                icon={TriangleAlert}
                tint="danger"
              />
            </li>
            <li className={statTileFrame}>
              <StatTileBody
                label="Overdue tasks"
                value={overdue}
                note="across running projects"
                icon={CalendarClock}
                tint="warning"
              />
            </li>
            <li className={statTileFrame}>
              <StatTileBody
                label="Completed"
                value={items.filter((p) => p.status === 'COMPLETED').length}
                note="delivered and closed"
                icon={CircleCheck}
                tint="success"
              />
            </li>
          </ul>
          <ul aria-label="Projects" className="grid gap-4 lg:grid-cols-2">
            {items.map((project) => (
              <li key={project.id}>
                <ProjectCard project={project} />
              </li>
            ))}
          </ul>
        </>
      )}

      <NewProjectDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}

function ProjectCard({ project }: { project: ProjectSummary }) {
  const status = PROJECT_STATUS[project.status];
  const owner = holderName(project.owner, project.ownerInvitee);
  return (
    <Link
      to="/projects/$id"
      params={{ id: project.id }}
      className="block h-full rounded-card border border-border bg-surface p-5 shadow-card transition hover:-translate-y-0.5 hover:border-border-strong hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-xs text-ink-muted">{project.code}</p>
          <h2 className="mt-0.5 text-base font-semibold text-ink">
            {project.name}
          </h2>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
          <Badge tone={status.tone}>{status.label}</Badge>
          <HealthBadge health={project.health} />
        </div>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Meter
          value={project.progress}
          label={`Progress, ${project.name}`}
          className="flex-1"
        />
        <span className="tabular w-12 text-right text-sm font-medium text-ink">
          {formatPercent(project.progress)}
        </span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div>
          <dt className="text-xs text-ink-muted">Owner</dt>
          <dd className="text-ink">{owner ?? 'Not given yet'}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">Ends</dt>
          <dd className="text-ink">
            {project.endDate ? formatDate(project.endDate) : 'No end date'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">Tasks</dt>
          <dd className="text-ink">
            {project.tasks.done} of {project.tasks.total} done
            {project.tasks.overdue > 0 && (
              <span className="text-danger">
                {' '}
                · {project.tasks.overdue} overdue
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">Next key milestone</dt>
          <dd className="truncate text-ink">
            {project.nextMilestone
              ? `${project.nextMilestone.title}${project.nextMilestone.dueDate ? ` · ${formatDate(project.nextMilestone.dueDate)}` : ''}`
              : 'None open'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">Budget</dt>
          <dd
            className={cn(
              'text-ink',
              project.finance?.overBudget && 'font-medium text-danger',
            )}
          >
            {project.finance
              ? project.finance.budgeted > 0
                ? `${formatPercent(((project.finance.spent + project.finance.committed) / project.finance.budgeted) * 100)} used${project.finance.overBudget ? ' · over budget' : ''}`
                : 'Nothing budgeted'
              : 'No budget yet'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">Resources</dt>
          <dd
            className={cn(
              'text-ink',
              project.resourcesWaiting > 0 && 'text-warning',
            )}
          >
            {project.resourcesWaiting > 0
              ? `${project.resourcesWaiting} waiting for approval`
              : 'None waiting'}
          </dd>
        </div>
      </dl>
    </Link>
  );
}

function NewProjectDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const office = hasAnyRole(useSession(), STRATEGY_EDITOR_ROLES);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [owner, setOwner] = useState<string | null>(null);
  const [sponsor, setSponsor] = useState<string | null>(null);
  const [approver, setApprover] = useState<string | null>(null);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const create = useApiMutation('createProject', {
    onSuccess: async (project) => {
      await queryClient.invalidateQueries();
      onOpenChange(false);
      void navigate({ to: '/projects/$id', params: { id: project.id } });
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const person = splitPerson(owner);
    create.mutate({
      body: {
        name,
        description: description || null,
        ownerId: person.memberId,
        ownerInvitationId: person.invitationId,
        sponsorId: sponsor,
        approverId: office ? approver : null,
        startDate: startDate || null,
        endDate: endDate || null,
      },
    });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="New project"
      description="Give it to its owner: they add a workstream per department and the tasks."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="new-project" loading={create.isPending}>
            Create project
          </Button>
        </>
      }
    >
      <form
        id="new-project"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        {create.error && (
          <Alert tone="danger">{errorMessage(create.error)}</Alert>
        )}
        <Field label="Name" required>
          {(c) => (
            <Input
              {...c}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Lagos microfinance launch"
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
        <PeoplePicker
          label="Owner"
          includeInvited
          hint={
            office
              ? 'Someone invited but not joined yet is emailed and gets the project when they join.'
              : 'Leave empty to own it yourself. The Strategy Office sees it as soon as it is created.'
          }
          value={owner}
          onChange={setOwner}
        />
        <PeoplePicker label="Sponsor" value={sponsor} onChange={setSponsor} />
        {office && <ApproverPicker value={approver} onChange={setApprover} />}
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
      </form>
    </Dialog>
  );
}
