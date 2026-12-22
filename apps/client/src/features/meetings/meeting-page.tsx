import {
  type MeetingActionView,
  type MeetingDetail,
  MeetingStatus,
  type PersonRef,
  TaskStatus,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { Download, Pencil, Plus, Trash2, Upload, Users } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { PeoplePicker } from '@/components/ui/people-picker';
import { ErrorState, Skeleton } from '@/components/ui/states';
import { download, upload } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/errors';
import { apiKey, useApiMutation, useApiQuery } from '@/lib/api/query';
import { splitPerson } from '@/lib/assignee';
import { ResponseNote } from '@/components/ui/response-note';
import {
  MoveDueDateButton,
  MoveDueDateDialog,
} from '@/components/ui/move-due-date';
import { movedNote } from '@/lib/moved-note';
import { cn } from '@/lib/cn';
import { formatBytes, formatDate, plural } from '@/lib/format';
import { saveFile } from '@/lib/save-file';
import { holderLabel, TASK_STATUS } from '../projects/labels';
import { MEETING_STATUS, meetingTimes } from './labels';
import { AttendeesField, ScheduleMeetingDialog } from './meetings';

const route = getRouteApi('/app/meetings/$id');

/** Keeps the meeting, the lists and My work in step. */
function useApplyMeeting(id: string) {
  const queryClient = useQueryClient();
  return async (detail: MeetingDetail) => {
    queryClient.setQueryData(apiKey('getMeeting', { params: { id } }), detail);
    await queryClient.invalidateQueries({ queryKey: ['listMeetings'] });
    await queryClient.invalidateQueries({ queryKey: ['getMyWork'] });
  };
}

export function MeetingPage() {
  const { id } = route.useParams();
  const meeting = useApiQuery('getMeeting', { params: { id } });
  if (meeting.isPending)
    return (
      <div className="flex flex-col gap-6">
        <output className="sr-only">Loading the meeting…</output>
        <Skeleton className="h-28" />
        <Skeleton className="h-64" />
      </div>
    );
  if (meeting.isError)
    return (
      <Card>
        <ErrorState
          error={meeting.error}
          onRetry={() => void meeting.refetch()}
          title="This meeting could not be opened"
        />
      </Card>
    );
  return <Meeting meeting={meeting.data} />;
}

function Meeting({ meeting }: { meeting: MeetingDetail }) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const apply = useApplyMeeting(meeting.id);
  const setStatus = useApiMutation('updateMeeting', { onSuccess: apply });
  const status = MEETING_STATUS[meeting.status];
  const { can, project } = meeting;
  useEffect(() => {
    document.title = `${meeting.title} · SIMS`;
  }, [meeting.title]);

  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/meetings"
        className="text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        Meeting Management Office
      </Link>
      <header className="rounded-card bg-sidebar p-6 text-white shadow-card">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-[0.12em] text-gold uppercase">
              Meeting
            </p>
            <h1 className="mt-1.5 text-2xl font-semibold md:text-3xl">
              {meeting.title}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <Badge tone={status.tone}>{status.label}</Badge>
              {meeting.confidential && (
                <Badge tone="warning">Confidential</Badge>
              )}
              {project &&
                (project.canOpen ? (
                  <Link
                    to="/projects/$id"
                    params={{ id: project.id }}
                    className="text-white/90 underline underline-offset-4 hover:text-white"
                  >
                    About {project.code} · {project.name}
                  </Link>
                ) : (
                  <span className="text-white/80">
                    About {project.code} · {project.name}
                  </span>
                ))}
            </div>
          </div>
          {can.edit && (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="meeting-status">
                Meeting status
              </label>
              <select
                id="meeting-status"
                className="h-10 rounded-md border border-white/20 bg-white/10 px-3 text-sm text-white"
                value={meeting.status}
                onChange={(e) =>
                  setStatus.mutate({
                    params: { id: meeting.id },
                    body: { status: e.target.value as MeetingStatus },
                  })
                }
              >
                {Object.values(MeetingStatus).map((s) => (
                  <option key={s} value={s} className="text-ink">
                    {MEETING_STATUS[s].label}
                  </option>
                ))}
              </select>
              <Button variant="secondary" onClick={() => setEditing(true)}>
                <Pencil aria-hidden="true" />
                Edit
              </Button>
              <Button
                variant="ghost"
                className="text-white hover:bg-white/10"
                aria-label="Delete meeting"
                onClick={() => setDeleting(true)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>
        <dl className="mt-6 grid gap-4 border-t border-white/10 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Fact
            label="When"
            value={[
              formatDate(meeting.meetingDate),
              meetingTimes(meeting.startTime, meeting.endTime),
            ]
              .filter(Boolean)
              .join(' · ')}
          />
          <Fact label="Where" value={meeting.location ?? 'Not given'} />
          <Fact label="Chair" value={meeting.chair?.name ?? 'Not recorded'} />
          <Fact
            label="Scheduled by"
            value={meeting.createdBy?.name ?? 'Not recorded'}
          />
        </dl>
      </header>
      {!meeting.partOf && (
        <Alert tone="info">
          You are not part of this meeting: you see it from the Strategy
          Office’s register, and cannot change it.
        </Alert>
      )}
      {setStatus.error && (
        <Alert tone="danger">{errorMessage(setStatus.error)}</Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-6">
          {meeting.agenda && (
            <Card>
              <CardHeader title="Agenda" />
              <CardBody className="pt-0 text-sm whitespace-pre-line text-ink">
                {meeting.agenda}
              </CardBody>
            </Card>
          )}
          <Minutes meeting={meeting} />
          <ActionItems meeting={meeting} />
        </div>
        <Attendees meeting={meeting} />
      </div>

      {editing && (
        <ScheduleMeetingDialog
          meeting={meeting}
          onClose={() => setEditing(false)}
        />
      )}
      {deleting && (
        <DeleteMeetingDialog
          meeting={meeting}
          onClose={() => setDeleting(false)}
        />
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

function Minutes({ meeting }: { meeting: MeetingDetail }) {
  const apply = useApplyMeeting(meeting.id);
  const save = useApiMutation('updateMeeting', { onSuccess: apply });
  const remove = useApiMutation('deleteMeetingFile', { onSuccess: apply });
  const [text, setText] = useState(meeting.minutes ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const dirty = text !== (meeting.minutes ?? '');

  const send = async (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    setBusy(true);
    setProblem(null);
    try {
      await apply(
        await upload('uploadMeetingFile', { params: { id: meeting.id } }, file),
      );
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const get = async (id: string) => {
    try {
      const file = await download('downloadMeetingFile', { params: { id } });
      saveFile(file.blob, file.fileName);
    } catch (e) {
      setProblem(errorMessage(e));
    }
  };

  return (
    <Card aria-labelledby="minutes">
      <CardHeader
        titleId="minutes"
        title="Minutes"
        description={
          meeting.can.edit
            ? 'Write what was discussed and agreed, or upload the minutes file. Writing them marks the meeting as held.'
            : undefined
        }
      />
      <CardBody className="flex flex-col gap-4 pt-0">
        {(problem || save.error || remove.error) && (
          <Alert tone="danger">
            {problem ?? errorMessage(save.error ?? remove.error)}
          </Alert>
        )}
        {meeting.can.edit ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              save.mutate({
                params: { id: meeting.id },
                body: { minutes: text || null },
              });
            }}
          >
            <Textarea
              aria-label="Minutes"
              rows={6}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Decisions, discussion points, next steps…"
            />
            <div>
              <Button
                type="submit"
                variant="secondary"
                disabled={!dirty}
                loading={save.isPending}
              >
                Save minutes
              </Button>
            </div>
          </form>
        ) : meeting.minutes ? (
          <p className="text-sm whitespace-pre-line text-ink">
            {meeting.minutes}
          </p>
        ) : meeting.files.length === 0 ? (
          <p className="text-sm text-ink-muted">No minutes recorded yet.</p>
        ) : null}

        {meeting.files.length > 0 && (
          <ul className="divide-y divide-border rounded-md border border-border">
            {meeting.files.map((f) => (
              <li
                key={f.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
              >
                <span className="min-w-0">
                  <span className="font-medium text-ink">{f.fileName}</span>
                  <span className="block text-xs text-ink-muted">
                    {formatBytes(f.sizeBytes)}
                    {f.uploadedBy && ` · ${f.uploadedBy.name}`}
                  </span>
                </span>
                <span className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Download ${f.fileName}`}
                    onClick={() => void get(f.id)}
                  >
                    <Download aria-hidden="true" />
                  </Button>
                  {f.can.delete && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${f.fileName}`}
                      onClick={() => remove.mutate({ params: { id: f.id } })}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {meeting.can.edit && (
          <div>
            <input
              ref={input}
              type="file"
              aria-label="Minutes file"
              tabIndex={-1}
              className="sr-only"
              onChange={(e) => void send(e.target.files?.[0])}
            />
            <Button
              variant="secondary"
              loading={busy}
              onClick={() => input.current?.click()}
            >
              {!busy && <Upload aria-hidden="true" />}
              Upload minutes file
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function ActionItems({ meeting }: { meeting: MeetingDetail }) {
  const [adding, setAdding] = useState(false);
  return (
    <Card aria-labelledby="actions">
      <CardHeader
        titleId="actions"
        title="Action items"
        description="Whoever an action item is given to sees it in My work and updates it there, even if they were not at the meeting."
        action={
          meeting.can.edit ? (
            <Button variant="secondary" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              Add action item
            </Button>
          ) : undefined
        }
      />
      <CardBody className="pt-0">
        {meeting.actionItems.length === 0 ? (
          <p className="text-sm text-ink-muted">No action items yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {meeting.actionItems.map((a) => (
              <ActionRow key={a.id} meeting={meeting} action={a} />
            ))}
          </ul>
        )}
      </CardBody>
      {adding && (
        <ActionDialog meeting={meeting} onClose={() => setAdding(false)} />
      )}
    </Card>
  );
}

function ActionRow({
  meeting,
  action,
}: {
  meeting: MeetingDetail;
  action: MeetingActionView;
}) {
  const apply = useApplyMeeting(meeting.id);
  const update = useApiMutation('updateMeetingAction', { onSuccess: apply });
  const remove = useApiMutation('deleteMeetingAction', { onSuccess: apply });
  const respond = useApiMutation('setMeetingActionResponse', {
    onSuccess: apply,
  });
  const [moving, setMoving] = useState(false);
  const moved = movedNote(action);
  const who = holderLabel(action.assignee, action.invitee) ?? 'Not given yet';
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p
          className={cn(
            'font-medium text-ink',
            action.status === 'DONE' && 'text-ink-muted line-through',
          )}
        >
          {action.title}
        </p>
        <p className="text-sm text-ink-muted">
          {who}
          {action.dueDate && (
            <span className={cn(action.overdue && 'font-medium text-danger')}>
              {' '}
              · due {formatDate(action.dueDate)}
              {action.overdue && ' · overdue'}
            </span>
          )}
          {moved && ` · ${moved}`}
        </p>
        {action.notes && (
          <p className="text-sm whitespace-pre-line text-ink-muted">
            {action.notes}
          </p>
        )}
        {!moving && (update.error || remove.error) && (
          <p className="text-xs text-danger">
            {errorMessage(update.error ?? remove.error)}
          </p>
        )}
        <ResponseNote
          title={action.title}
          response={action.response}
          canRespond={action.can.status}
          pending={respond.isPending}
          error={respond.error}
          onSave={(response, done) =>
            respond.mutate(
              { params: { id: action.id }, body: { response } },
              { onSuccess: done },
            )
          }
        />
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {action.can.status ? (
          <Select
            aria-label={`Status of ${action.title}`}
            className="w-40"
            value={action.status}
            onChange={(e) =>
              update.mutate({
                params: { id: action.id },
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
          <Badge tone={TASK_STATUS[action.status].tone}>
            {TASK_STATUS[action.status].label}
          </Badge>
        )}
        {action.can.edit && (
          <MoveDueDateButton
            title={action.title}
            onClick={() => setMoving(true)}
          />
        )}
        {action.can.edit && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove ${action.title}`}
            loading={remove.isPending}
            onClick={() => remove.mutate({ params: { id: action.id } })}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        )}
      </div>
      {moving && (
        <MoveDueDateDialog
          title={action.title}
          dueDate={action.dueDate}
          pending={update.isPending}
          error={update.error}
          onClose={() => setMoving(false)}
          onSave={(body) =>
            update.mutate(
              { params: { id: action.id }, body },
              { onSuccess: () => setMoving(false) },
            )
          }
        />
      )}
    </li>
  );
}

function ActionDialog({
  meeting,
  onClose,
}: {
  meeting: MeetingDetail;
  onClose: () => void;
}) {
  const apply = useApplyMeeting(meeting.id);
  const add = useApiMutation('addMeetingAction', {
    onSuccess: async (detail) => {
      await apply(detail);
      onClose();
    },
  });
  const [title, setTitle] = useState('');
  const [who, setWho] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const person = splitPerson(who);
    add.mutate({
      params: { id: meeting.id },
      body: {
        title,
        assigneeId: person.memberId,
        assigneeInvitationId: person.invitationId,
        dueDate: dueDate || null,
        notes: notes || null,
      },
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="New action item"
      description={`From ${meeting.title}. Whoever you give it to also sees this meeting.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="meeting-action" loading={add.isPending}>
            Add action item
          </Button>
        </>
      }
    >
      <form
        id="meeting-action"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        {add.error && <Alert tone="danger">{errorMessage(add.error)}</Alert>}
        <Field label="Action" required>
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
          hint="Someone invited but not joined yet is emailed and gets it when they join."
          value={who}
          onChange={setWho}
        />
        <div className="grid gap-4 sm:grid-cols-2">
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

function Attendees({ meeting }: { meeting: MeetingDetail }) {
  const apply = useApplyMeeting(meeting.id);
  const set = useApiMutation('setMeetingAttendees', { onSuccess: apply });
  const [changing, setChanging] = useState(false);
  const held = meeting.status === 'HELD';
  const mark = (membershipId: string, attended: boolean) =>
    set.mutate({
      params: { id: meeting.id },
      body: {
        attendees: meeting.attendeeList.map((a) => ({
          membershipId: a.person.membershipId,
          attended:
            a.person.membershipId === membershipId ? attended : a.attended,
        })),
      },
    });
  return (
    <Card aria-labelledby="attendees" className="h-fit">
      <CardHeader
        titleId="attendees"
        title="Attendees"
        description={meeting.can.edit && held ? 'Tick who came.' : undefined}
        action={
          meeting.can.edit ? (
            <Button variant="ghost" size="sm" onClick={() => setChanging(true)}>
              <Users aria-hidden="true" />
              Change
            </Button>
          ) : undefined
        }
      />
      <CardBody className="pt-0">
        {set.error && <Alert tone="danger">{errorMessage(set.error)}</Alert>}
        {meeting.attendeeList.length === 0 ? (
          <p className="text-sm text-ink-muted">No one invited yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {meeting.attendeeList.map(({ person, attended }) => (
              <li
                key={person.membershipId}
                className="flex items-center justify-between gap-2 text-sm"
              >
                <span className="min-w-0">
                  <span className="text-ink">{person.name}</span>
                  {person.jobTitle && (
                    <span className="block text-xs text-ink-muted">
                      {person.jobTitle}
                    </span>
                  )}
                </span>
                {meeting.can.edit && held ? (
                  <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                    <input
                      type="checkbox"
                      className="size-4"
                      aria-label={`${person.name} came`}
                      checked={attended === true}
                      onChange={(e) =>
                        mark(person.membershipId, e.target.checked)
                      }
                    />
                    Came
                  </label>
                ) : attended !== null ? (
                  <Badge tone={attended ? 'success' : 'neutral'}>
                    {attended ? 'Came' : 'Absent'}
                  </Badge>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      {changing && (
        <AttendeesDialog meeting={meeting} onClose={() => setChanging(false)} />
      )}
    </Card>
  );
}

function AttendeesDialog({
  meeting,
  onClose,
}: {
  meeting: MeetingDetail;
  onClose: () => void;
}) {
  const apply = useApplyMeeting(meeting.id);
  const set = useApiMutation('setMeetingAttendees', {
    onSuccess: async (detail) => {
      await apply(detail);
      onClose();
    },
  });
  const [people, setPeople] = useState<PersonRef[]>(
    meeting.attendeeList.map((a) => a.person),
  );
  const attended = new Map(
    meeting.attendeeList.map((a) => [a.person.membershipId, a.attended]),
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Who is invited"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={set.isPending}
            onClick={() =>
              set.mutate({
                params: { id: meeting.id },
                body: {
                  attendees: people.map((p) => ({
                    membershipId: p.membershipId,
                    attended: attended.get(p.membershipId) ?? null,
                  })),
                },
              })
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {set.error && <Alert tone="danger">{errorMessage(set.error)}</Alert>}
        <AttendeesField value={people} onChange={setPeople} />
      </div>
    </Dialog>
  );
}

function DeleteMeetingDialog({
  meeting,
  onClose,
}: {
  meeting: MeetingDetail;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const remove = useApiMutation('deleteMeeting', {
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['listMeetings'] });
      await queryClient.invalidateQueries({ queryKey: ['getMyWork'] });
      onClose();
      void navigate({ to: '/meetings' });
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Delete ${meeting.title}?`}
      description={
        meeting.actionItems.length
          ? `Its minutes, attendee list and ${plural(meeting.actionItems.length, 'action item')} go with it, including from the My work of whoever holds them.`
          : 'Its minutes and attendee list go with it.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() => remove.mutate({ params: { id: meeting.id } })}
          >
            Delete meeting
          </Button>
        </>
      }
    >
      {remove.error && (
        <Alert tone="danger">{errorMessage(remove.error)}</Alert>
      )}
    </Dialog>
  );
}
