import { type LatestResponse, type MyWork, TaskStatus } from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Alert } from '@/components/ui/alert';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Select } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { errorMessage } from '@/lib/api/errors';
import { ResponseNote } from '@/components/ui/response-note';
import { apiKey, useApiMutation, useApiQuery } from '@/lib/api/query';
import { formatDate } from '@/lib/format';
import { STATUS_LABELS } from '../initiative/labels';
import { MEETING_STATUS } from '../meetings/labels';
import { PROJECT_STATUS } from '../projects/labels';

const TASK_WORDS: Record<TaskStatus, string> = {
  TODO: 'To do',
  IN_PROGRESS: 'In progress',
  DONE: 'Done',
  BLOCKED: 'Blocked',
};

/**
 * "My work": the tasks given to the caller and the initiatives they own.
 * New members land here when work was given to them while invited (ADR-040).
 */
export function MyWorkPage() {
  const work = useApiQuery('getMyWork', {});

  if (work.isPending) {
    return (
      <div className="flex flex-col gap-6">
        <output className="sr-only">Loading your work…</output>
        <Skeleton className="h-8 w-60" />
        <Skeleton className="h-48" />
      </div>
    );
  }
  if (work.isError) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="My work" />
        <Card>
          <ErrorState error={work.error} onRetry={() => void work.refetch()} />
        </Card>
      </div>
    );
  }

  const {
    tasks,
    initiatives,
    projects,
    projectTasks,
    meetings,
    meetingActions,
  } = work.data;
  const nothing =
    tasks.length +
      initiatives.length +
      projects.length +
      projectTasks.length +
      meetings.length +
      meetingActions.length ===
    0;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="My work"
        description="What has been given to you: the tasks you are responsible for, the initiatives and projects you own, and the meetings you are in."
      />
      {nothing ? (
        <Card>
          <EmptyState
            title="Nothing has been given to you yet"
            description="When someone gives you a task or makes you the owner of an initiative or a project, it appears here."
          />
        </Card>
      ) : (
        <>
          {initiatives.length > 0 && <Initiatives items={initiatives} />}
          {tasks.length > 0 && <Tasks items={tasks} />}
          {projects.length > 0 && <Projects items={projects} />}
          {projectTasks.length > 0 && <ProjectTasks items={projectTasks} />}
          {meetingActions.length > 0 && (
            <MeetingActions items={meetingActions} />
          )}
          {meetings.length > 0 && <Meetings items={meetings} />}
        </>
      )}
      <EmailReminders on={work.data.emailReminders} />
    </div>
  );
}

/** Their own choice: reminder emails on or off (ADR-043). */
function EmailReminders({ on }: { on: boolean }) {
  const queryClient = useQueryClient();
  const save = useApiMutation('updateEmailPreferences', {
    onSuccess: (prefs) =>
      queryClient.setQueryData<MyWork>(apiKey('getMyWork', {}), (old) =>
        old ? { ...old, ...prefs } : old,
      ),
  });
  const checked = save.isPending
    ? (save.variables?.body.emailReminders ?? on)
    : on;
  return (
    <Card id="email" aria-labelledby="email-title">
      <CardHeader
        titleId="email-title"
        title="Email reminders"
        description="A weekly email of what needs your attention, and a note when something of yours is due soon. Each reminder comes once."
      />
      <CardBody className="flex flex-col gap-3 pt-3">
        <label className="flex items-center gap-3 text-sm text-ink">
          <input
            type="checkbox"
            className="size-4"
            checked={checked}
            disabled={save.isPending}
            onChange={(e) =>
              save.mutate({ body: { emailReminders: e.target.checked } })
            }
          />
          Email me reminders
        </label>
        {save.isError && (
          <Alert tone="danger">{errorMessage(save.error)}</Alert>
        )}
      </CardBody>
    </Card>
  );
}

function Initiatives({ items }: { items: MyWork['initiatives'] }) {
  return (
    <Card aria-labelledby="my-initiatives">
      <CardHeader
        titleId="my-initiatives"
        title="Initiatives you own"
        description="You plan them, start delivery and report on them."
      />
      <CardBody className="pt-0">
        <ul className="divide-y divide-border">
          {items.map((initiative) => (
            <li
              key={initiative.id}
              className="flex flex-wrap items-center justify-between gap-2 py-3"
            >
              <Link
                to="/initiatives/$id"
                params={{ id: initiative.id }}
                className="font-medium text-ink hover:underline"
              >
                <span className="mr-2 font-mono text-xs text-ink-muted">
                  {initiative.code}
                </span>
                {initiative.title}
              </Link>
              <span className="text-xs text-ink-muted">
                {STATUS_LABELS[initiative.status]}
                {initiative.dueDate &&
                  ` · due ${formatDate(initiative.dueDate)}`}
              </span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

function Tasks({ items }: { items: MyWork['tasks'] }) {
  const queryClient = useQueryClient();
  // The assignee may change a task's status (chapter 13.8).
  const update = useApiMutation('updateTask', {
    onSuccess: () => queryClient.invalidateQueries(),
  });
  return (
    <Card aria-labelledby="my-tasks">
      <CardHeader
        titleId="my-tasks"
        title="Your tasks"
        description="Soonest due first. Mark each one as you go; done tasks drop off this list."
      />
      <CardBody className="pt-0">
        {update.error && (
          <Alert tone="danger" className="mb-3">
            {errorMessage(update.error)}
          </Alert>
        )}
        <ul className="divide-y divide-border">
          {items.map((task) => (
            <li
              key={task.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <div className="min-w-0">
                <p className="font-medium text-ink">{task.title}</p>
                <p className="text-xs text-ink-muted">
                  <Link
                    to="/initiatives/$id"
                    params={{ id: task.initiative.id }}
                    className="hover:underline"
                  >
                    {task.initiative.code} · {task.initiative.title}
                  </Link>
                  {` · ${task.milestone}`}
                  {task.dueDate && ` · due ${formatDate(task.dueDate)}`}
                </p>
              </div>
              <Select
                aria-label={`Status of ${task.title}`}
                value={task.status}
                disabled={update.isPending}
                className="h-8 w-auto"
                onChange={(event) =>
                  update.mutate({
                    params: { id: task.id },
                    body: { status: event.target.value as TaskStatus },
                  })
                }
              >
                {Object.values(TaskStatus).map((status) => (
                  <option key={status} value={status}>
                    {TASK_WORDS[status]}
                  </option>
                ))}
              </Select>
              <div className="basis-full">
                <TaskResponse item={task} />
              </div>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

function Projects({ items }: { items: MyWork['projects'] }) {
  return (
    <Card aria-labelledby="my-projects">
      <CardHeader
        titleId="my-projects"
        title="Projects you own"
        description="You plan their workstreams and tasks and see them through."
      />
      <CardBody className="pt-0">
        <ul className="divide-y divide-border">
          {items.map((project) => (
            <li
              key={project.id}
              className="flex flex-wrap items-center justify-between gap-2 py-3"
            >
              <Link
                to="/projects/$id"
                params={{ id: project.id }}
                className="font-medium text-ink hover:underline"
              >
                <span className="mr-2 font-mono text-xs text-ink-muted">
                  {project.code}
                </span>
                {project.name}
              </Link>
              <span className="text-xs text-ink-muted">
                {PROJECT_STATUS[project.status].label}
                {project.dueDate && ` · ends ${formatDate(project.dueDate)}`}
              </span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

function Meetings({ items }: { items: MyWork['meetings'] }) {
  return (
    <Card aria-labelledby="my-meetings">
      <CardHeader
        titleId="my-meetings"
        title="Meetings"
        description="Meetings you chair, scheduled or attend, from the last two weeks on."
        action={
          <Link
            to="/meetings"
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            All your meetings
          </Link>
        }
      />
      <CardBody className="pt-0">
        <ul className="divide-y divide-border">
          {items.map((meeting) => (
            <li
              key={meeting.id}
              className="flex flex-wrap items-center justify-between gap-2 py-3"
            >
              <div className="min-w-0">
                <Link
                  to="/meetings/$id"
                  params={{ id: meeting.id }}
                  className="font-medium text-ink hover:underline"
                >
                  {meeting.title}
                </Link>
                {(meeting.project || meeting.chair) && (
                  <p className="text-xs text-ink-muted">
                    {[
                      meeting.project &&
                        `${meeting.project.code} · ${meeting.project.name}`,
                      meeting.chair && 'you chair it',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
              <span className="text-xs text-ink-muted">
                {formatDate(meeting.meetingDate)}
                {meeting.startTime && ` · ${meeting.startTime}`} ·{' '}
                {MEETING_STATUS[meeting.status].label}
              </span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

function ProjectTasks({ items }: { items: MyWork['projectTasks'] }) {
  const queryClient = useQueryClient();
  const update = useApiMutation('updateProjectTask', {
    onSuccess: () => queryClient.invalidateQueries(),
  });
  return (
    <Card aria-labelledby="my-project-tasks">
      <CardHeader
        titleId="my-project-tasks"
        title="Your project tasks"
        description="Soonest due first. Done tasks drop off this list."
      />
      <CardBody className="pt-0">
        {update.error && (
          <Alert tone="danger" className="mb-3">
            {errorMessage(update.error)}
          </Alert>
        )}
        <ul className="divide-y divide-border">
          {items.map((task) => (
            <li
              key={task.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <div className="min-w-0">
                <p className="font-medium text-ink">
                  {task.title}
                  {task.isMilestone && (
                    <span className="ml-2 text-xs font-semibold text-impact-text">
                      Key milestone
                    </span>
                  )}
                </p>
                <p className="text-xs text-ink-muted">
                  <Link
                    to="/projects/$id"
                    params={{ id: task.project.id }}
                    className="hover:underline"
                  >
                    {task.project.code} · {task.project.name}
                  </Link>
                  {` · ${task.workstream}`}
                  {task.dueDate && ` · due ${formatDate(task.dueDate)}`}
                </p>
              </div>
              <Select
                aria-label={`Status of ${task.title}`}
                value={task.status}
                disabled={update.isPending}
                className="h-8 w-auto"
                onChange={(event) =>
                  update.mutate({
                    params: { id: task.id },
                    body: { status: event.target.value as TaskStatus },
                  })
                }
              >
                {Object.values(TaskStatus).map((status) => (
                  <option key={status} value={status}>
                    {TASK_WORDS[status]}
                  </option>
                ))}
              </Select>
              <div className="basis-full">
                <ProjectTaskResponse item={task} />
              </div>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

function MeetingActions({ items }: { items: MyWork['meetingActions'] }) {
  const queryClient = useQueryClient();
  const update = useApiMutation('updateMeetingAction', {
    onSuccess: () => queryClient.invalidateQueries(),
  });
  return (
    <Card aria-labelledby="my-meeting-actions">
      <CardHeader
        titleId="my-meeting-actions"
        title="Action items from meetings"
        description="Soonest due first. Done ones drop off this list."
      />
      <CardBody className="pt-0">
        {update.error && (
          <Alert tone="danger" className="mb-3">
            {errorMessage(update.error)}
          </Alert>
        )}
        <ul className="divide-y divide-border">
          {items.map((action) => (
            <li
              key={action.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <div className="min-w-0">
                <p className="font-medium text-ink">{action.title}</p>
                <p className="text-xs text-ink-muted">
                  From{' '}
                  <Link
                    to="/meetings/$id"
                    params={{ id: action.meeting.id }}
                    className="hover:underline"
                  >
                    {action.meeting.title},{' '}
                    {formatDate(action.meeting.meetingDate)}
                  </Link>
                  {action.dueDate && ` · due ${formatDate(action.dueDate)}`}
                </p>
              </div>
              <Select
                aria-label={`Status of ${action.title}`}
                value={action.status}
                disabled={update.isPending}
                className="h-8 w-auto"
                onChange={(event) =>
                  update.mutate({
                    params: { id: action.id },
                    body: { status: event.target.value as TaskStatus },
                  })
                }
              >
                {Object.values(TaskStatus).map((status) => (
                  <option key={status} value={status}>
                    {TASK_WORDS[status]}
                  </option>
                ))}
              </Select>
              <div className="basis-full">
                <ActionResponse item={action} />
              </div>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

type Respondable = {
  id: string;
  title: string;
  response: LatestResponse | null;
};

/** The latest response on a plan task, written here by its holder (slice 49a). */
function TaskResponse({ item }: { item: Respondable }) {
  const queryClient = useQueryClient();
  const save = useApiMutation('setTaskResponse', {
    onSuccess: () => queryClient.invalidateQueries(),
  });
  return (
    <ResponseNote
      title={item.title}
      response={item.response}
      canRespond
      pending={save.isPending}
      error={save.error}
      onSave={(response, done) =>
        save.mutate(
          { params: { id: item.id }, body: { response } },
          { onSuccess: done },
        )
      }
    />
  );
}

function ProjectTaskResponse({ item }: { item: Respondable }) {
  const queryClient = useQueryClient();
  const save = useApiMutation('setProjectTaskResponse', {
    onSuccess: () => queryClient.invalidateQueries(),
  });
  return (
    <ResponseNote
      title={item.title}
      response={item.response}
      canRespond
      pending={save.isPending}
      error={save.error}
      onSave={(response, done) =>
        save.mutate(
          { params: { id: item.id }, body: { response } },
          { onSuccess: done },
        )
      }
    />
  );
}

function ActionResponse({ item }: { item: Respondable }) {
  const queryClient = useQueryClient();
  const save = useApiMutation('setMeetingActionResponse', {
    onSuccess: () => queryClient.invalidateQueries(),
  });
  return (
    <ResponseNote
      title={item.title}
      response={item.response}
      canRespond
      pending={save.isPending}
      error={save.error}
      onSave={(response, done) =>
        save.mutate(
          { params: { id: item.id }, body: { response } },
          { onSuccess: done },
        )
      }
    />
  );
}
