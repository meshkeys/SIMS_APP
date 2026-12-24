import type { MeetingDetail, MeetingSummary, PersonRef } from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { CalendarPlus, FileText, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { PeoplePicker } from '@/components/ui/people-picker';
import { SearchPicker } from '@/components/ui/search-picker';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { errorMessage, fieldError } from '@/lib/api/errors';
import { apiKey, useApiMutation, useApiQuery } from '@/lib/api/query';
import { formatDate, plural } from '@/lib/format';
import { useDebounced } from '@/lib/use-debounced';
import { MEETING_STATUS, meetingTimes } from './labels';

interface ProjectChoice {
  id: string;
  code: string;
  name: string;
}

/**
 * The meetings about a project, on its page (ADR-049): only those the viewer
 * is part of, since a meeting belongs to its own people.
 */
export function ProjectMeetingsSection({
  project,
}: {
  project: ProjectChoice;
}) {
  const meetings = useApiQuery('listMeetings', {
    query: { projectId: project.id },
  });
  const [scheduling, setScheduling] = useState(false);
  return (
    <section aria-labelledby="meetings" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="meetings" className="text-lg font-semibold text-ink">
            Meetings
          </h2>
          <p className="text-sm text-ink-muted">
            Meetings about this project that you are part of. Linking a meeting
            to a project does not show it to the project’s team.
          </p>
        </div>
        <Button onClick={() => setScheduling(true)}>
          <CalendarPlus aria-hidden="true" />
          Schedule a meeting
        </Button>
      </div>
      {meetings.isPending ? (
        <Skeleton className="h-32" />
      ) : meetings.isError ? (
        <Card>
          <ErrorState
            error={meetings.error}
            onRetry={() => void meetings.refetch()}
            title="The meetings could not be loaded"
          />
        </Card>
      ) : meetings.data.items.length === 0 ? (
        <Card>
          <EmptyState
            title="No meetings you are part of"
            description="Schedule one about this project: name it, pick who attends, then record the minutes and action items."
          />
        </Card>
      ) : (
        <MeetingList items={meetings.data.items} showProject={false} />
      )}
      {scheduling && (
        <ScheduleMeetingDialog
          project={project}
          onClose={() => setScheduling(false)}
        />
      )}
    </section>
  );
}

export function MeetingList({
  items,
  showProject = true,
  label,
}: {
  items: MeetingSummary[];
  showProject?: boolean;
  label?: string;
}) {
  return (
    <Card>
      <CardBody className="p-0">
        <ul className="divide-y divide-border" aria-label={label}>
          {items.map((m) => (
            <MeetingRow key={m.id} meeting={m} showProject={showProject} />
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

function MeetingRow({
  meeting,
  showProject,
}: {
  meeting: MeetingSummary;
  showProject: boolean;
}) {
  const status = MEETING_STATUS[meeting.status];
  const when = [
    formatDate(meeting.meetingDate),
    meetingTimes(meeting.startTime, meeting.endTime),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <li>
      <Link
        to="/meetings/$id"
        params={{ id: meeting.id }}
        className="flex flex-col gap-2 px-5 py-4 hover:bg-surface-muted sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          <p className="font-medium text-ink">{meeting.title}</p>
          <p className="text-sm text-ink-muted">
            {[
              when,
              meeting.location,
              meeting.chairedByMe
                ? 'you chair it'
                : meeting.chair
                  ? `chaired by ${meeting.chair.name}`
                  : null,
              showProject && meeting.project ? meeting.project.code : null,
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
          {meeting.hasMinutes && (
            <span className="inline-flex items-center gap-1">
              <FileText aria-hidden="true" className="size-3.5" />
              Minutes
            </span>
          )}
          {meeting.confidential && <Badge tone="warning">Confidential</Badge>}
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
      </Link>
    </li>
  );
}

/** Pick people who have joined SIMS, one after another. */
export function AttendeesField({
  value,
  onChange,
}: {
  value: PersonRef[];
  onChange: (people: PersonRef[]) => void;
}) {
  const [text, setText] = useState('');
  const [round, setRound] = useState(0);
  const q = useDebounced(text, 250);
  const members = useApiQuery(
    'listMembers',
    { query: { q: q || undefined, pageSize: 8 } },
    { placeholderData: (previous) => previous },
  );
  const chosen = new Set(value.map((p) => p.membershipId));
  const items = (members.data?.items ?? []).filter(
    (m) => !chosen.has(m.membershipId),
  );
  return (
    <div className="flex flex-col gap-2">
      <SearchPicker
        key={round}
        label="Attendees"
        hint="People who have joined SIMS. They see the meeting, its minutes and its action items."
        value={null}
        onSearch={setText}
        searching={members.isFetching}
        placeholder="Add someone by name or job title"
        empty="No one else matches"
        items={items.map((m) => ({
          id: m.membershipId,
          label: m.name,
          detail:
            [m.jobTitle, m.department?.name].filter(Boolean).join(' · ') ||
            m.email,
        }))}
        onChange={(id) => {
          const person = members.data?.items.find((m) => m.membershipId === id);
          if (person)
            onChange([
              ...value,
              {
                membershipId: person.membershipId,
                name: person.name,
                jobTitle: person.jobTitle,
              },
            ]);
          setRound((r) => r + 1);
        }}
      />
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Chosen attendees">
          {value.map((p) => (
            <li
              key={p.membershipId}
              className="inline-flex items-center gap-1 rounded-full bg-neutral-soft py-1 pr-1 pl-3 text-sm text-ink"
            >
              {p.name}
              <button
                type="button"
                className="rounded-full p-0.5 hover:bg-surface"
                aria-label={`Remove ${p.name}`}
                onClick={() =>
                  onChange(
                    value.filter((x) => x.membershipId !== p.membershipId),
                  )
                }
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The projects the caller can see, to say what a meeting is about. */
function ProjectField({
  value,
  onChange,
  fixed,
}: {
  value: string;
  onChange: (id: string) => void;
  fixed?: ProjectChoice | null;
}) {
  const projects = useApiQuery(
    'listProjects',
    {},
    {
      enabled: !fixed,
    },
  );
  const options: ProjectChoice[] = fixed
    ? [fixed]
    : (projects.data?.items ?? []).filter(
        (p) =>
          p.id === value ||
          (p.status !== 'COMPLETED' && p.status !== 'CANCELLED'),
      );
  return (
    <Field
      label="About a project"
      hint="Optional. It does not show the meeting to the project’s team."
    >
      {(c) => (
        <Select {...c} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">No project</option>
          {options.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} · {p.name}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/** Schedule a new meeting, or change one (title, when, where, chair). */
export function ScheduleMeetingDialog({
  project,
  meeting,
  onClose,
}: {
  /** Opened from a project's page: the meeting is about it. */
  project?: ProjectChoice;
  meeting?: MeetingDetail;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const done = async (detail: MeetingDetail) => {
    queryClient.setQueryData(
      apiKey('getMeeting', { params: { id: detail.id } }),
      detail,
    );
    await queryClient.invalidateQueries({ queryKey: ['listMeetings'] });
    await queryClient.invalidateQueries({ queryKey: ['getMyWork'] });
    onClose();
    if (!meeting)
      void navigate({ to: '/meetings/$id', params: { id: detail.id } });
  };
  const create = useApiMutation('createMeeting', { onSuccess: done });
  const save = useApiMutation('updateMeeting', { onSuccess: done });
  const [title, setTitle] = useState(meeting?.title ?? '');
  const [meetingDate, setMeetingDate] = useState(meeting?.meetingDate ?? '');
  const [startTime, setStartTime] = useState(meeting?.startTime ?? '');
  const [endTime, setEndTime] = useState(meeting?.endTime ?? '');
  const [location, setLocation] = useState(meeting?.location ?? '');
  const [agenda, setAgenda] = useState(meeting?.agenda ?? '');
  const [projectId, setProjectId] = useState(
    meeting ? (meeting.project?.id ?? '') : (project?.id ?? ''),
  );
  const [chair, setChair] = useState<string | null>(
    meeting?.chair?.membershipId ?? null,
  );
  const [attendees, setAttendees] = useState<PersonRef[]>([]);
  const [confidential, setConfidential] = useState(
    meeting?.confidential ?? false,
  );
  const error = create.error ?? save.error;
  // Checked here first, so people see what to fix before anything is sent.
  const [problems, setProblems] = useState<Record<string, string>>({});
  const problem = (field: string) =>
    problems[field] ?? fieldError(error, field);
  const fix = (field: string) =>
    setProblems(({ [field]: _gone, ...rest }) => rest);
  // A meeting's project stays listed even if the caller cannot see it.
  const fixed =
    project ??
    (meeting?.project && !meeting.project.canOpen ? meeting.project : null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (title.trim().length < 2)
      found.title = title.trim()
        ? 'Use at least 2 characters'
        : 'Give the meeting a name';
    if (!meetingDate) found.meetingDate = 'Choose the date';
    if (startTime && endTime && endTime <= startTime)
      found.endTime = `Choose a time after the start (${new Date(
        `1970-01-01T${startTime}:00`,
      ).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })})`;
    if (endTime && !startTime)
      found.startTime = 'Add the start time, or clear the end time';
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    const fields = {
      title,
      meetingDate,
      startTime: startTime || null,
      endTime: endTime || null,
      location: location || null,
      agenda: agenda || null,
      projectId: projectId || null,
      confidential,
    };
    if (meeting)
      save.mutate({
        params: { id: meeting.id },
        body: { ...fields, ...(chair ? { chairId: chair } : {}) },
      });
    else
      create.mutate({
        body: {
          ...fields,
          chairId: chair,
          attendeeIds: attendees.map((a) => a.membershipId),
        },
      });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={meeting ? 'Change the meeting' : 'Schedule a meeting'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="meeting"
            loading={create.isPending || save.isPending}
          >
            {meeting ? 'Save' : 'Schedule'}
          </Button>
        </>
      }
    >
      <form
        id="meeting"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        {Object.keys(problems).length > 0 ? (
          <Alert tone="danger">
            {Object.keys(problems).length === 1
              ? 'Please fix the field marked below.'
              : `Please fix the ${Object.keys(problems).length} fields marked below.`}
          </Alert>
        ) : (
          error && <Alert tone="danger">{errorMessage(error)}</Alert>
        )}
        <Field
          label="Meeting name"
          required
          hint="e.g. Year-end party committee, Weekly launch review"
          error={problem('title')}
        >
          {(c) => (
            <Input
              {...c}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                fix('title');
              }}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Date" required error={problem('meetingDate')}>
            {(c) => (
              <Input
                {...c}
                type="date"
                value={meetingDate}
                onChange={(e) => {
                  setMeetingDate(e.target.value);
                  fix('meetingDate');
                }}
              />
            )}
          </Field>
          <Field label="Starts" error={problem('startTime')}>
            {(c) => (
              <Input
                {...c}
                type="time"
                value={startTime}
                onChange={(e) => {
                  setStartTime(e.target.value);
                  fix('startTime');
                  fix('endTime');
                }}
              />
            )}
          </Field>
          <Field label="Ends" error={problem('endTime')}>
            {(c) => (
              <Input
                {...c}
                type="time"
                value={endTime}
                onChange={(e) => {
                  setEndTime(e.target.value);
                  fix('endTime');
                  fix('startTime');
                }}
              />
            )}
          </Field>
        </div>
        <Field
          label="Where"
          hint="A room, an address or a video link"
          error={problem('location')}
        >
          {(c) => (
            <Input
              {...c}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <PeoplePicker
            label="Chair"
            hint={meeting ? undefined : 'You, if left empty.'}
            value={chair}
            onChange={setChair}
            initialPerson={meeting?.chair}
          />
          <ProjectField
            value={projectId}
            onChange={setProjectId}
            fixed={fixed}
          />
        </div>
        {!meeting && (
          <AttendeesField value={attendees} onChange={setAttendees} />
        )}
        <Field label="Agenda" error={problem('agenda')}>
          {(c) => (
            <Textarea
              {...c}
              rows={3}
              value={agenda}
              onChange={(e) => setAgenda(e.target.value)}
            />
          )}
        </Field>
        <label className="flex items-start gap-2 text-sm text-ink">
          <input
            type="checkbox"
            className="mt-0.5 size-4"
            checked={confidential}
            onChange={(e) => setConfidential(e.target.checked)}
          />
          <span>
            Confidential
            <span className="block text-xs text-ink-muted">
              The Strategy Office’s register shows only its name, date, chair
              and action counts. Its agenda, minutes, files and action items
              stay with its own people.
            </span>
          </span>
        </label>
      </form>
    </Dialog>
  );
}
