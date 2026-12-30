import {
  type QuestionSubject,
  THREAD_KIND_LABELS,
  THREAD_STATUS_LABELS,
  type ThreadKind,
  type ThreadStatus,
  type ThreadView,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { MessagesSquare } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useSession } from '@/auth/use-auth';
import { Alert } from '@/components/ui/alert';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, Textarea } from '@/components/ui/form';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { errorMessage } from '@/lib/api/errors';
import { apiKey, useApiMutation, useApiQuery } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import { formatInstantDate } from '@/lib/format';

const KIND_TONE: Record<ThreadKind, Tone> = {
  COMMENT: 'neutral',
  QUESTION: 'info',
  INTERVENTION: 'danger',
};

const STATUS_TONE: Record<ThreadStatus, Tone> = {
  OPEN: 'warning',
  ANSWERED: 'success',
  CLOSED: 'neutral',
};

const KIND_HINT: Record<ThreadKind, string> = {
  COMMENT: 'A remark for the people on this. It needs no answer.',
  QUESTION: 'Management answers it here. You close it once you are satisfied.',
  INTERVENTION:
    'A concern that needs action. The MD/CEO hears of it as well as the people on this.',
};

/** Keeps every list of threads and the Board questions page in step. */
function useRefresh() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('listThreads') }),
      queryClient.invalidateQueries({ queryKey: apiKey('getQuestionLog') }),
      queryClient.invalidateQueries({
        queryKey: apiKey('getInitiativeConversation'),
      }),
    ]);
}

/**
 * Board oversight on the plan, a strategy element or an initiative
 * (ADR-070): comments, questions and interventions, newest first, and a box
 * to start one. Nothing here changes the item itself.
 */
export function ThreadsPanel({
  subjectType,
  subjectId,
  description = 'Comments and questions from the Board and management. They change nothing here; management answers questions and the asker closes them.',
}: {
  subjectType: QuestionSubject;
  subjectId: string;
  description?: string;
}) {
  const titleId = `threads-${subjectId}`;
  return (
    <Card aria-labelledby={titleId}>
      <CardHeader
        titleId={titleId}
        title="Questions and comments"
        description={description}
      />
      <CardBody>
        <Threads subjectType={subjectType} subjectId={subjectId} />
      </CardBody>
    </Card>
  );
}

/**
 * A "Questions" button for a row (a KPI, a task) that opens its threads in
 * a dialog (slice 56b2).
 */
export function QuestionsButton({
  subjectType,
  subjectId,
  name,
}: {
  subjectType: QuestionSubject;
  subjectId: string;
  /** What it is about, for the dialog's title and the button's label. */
  name: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Questions about ${name}`}
        title="Questions and comments"
        onClick={() => setOpen(true)}
      >
        <MessagesSquare />
      </Button>
      {open && (
        <Dialog
          open
          onOpenChange={(next) => !next && setOpen(false)}
          title={`Questions about ${name}`}
          description="Comments and questions from the Board and management. They change nothing here; management answers questions and the asker closes them."
          className="max-w-2xl"
        >
          <Threads subjectType={subjectType} subjectId={subjectId} />
        </Dialog>
      )}
    </>
  );
}

/** The threads on one subject and a box to start one. */
function Threads({
  subjectType,
  subjectId,
}: {
  subjectType: QuestionSubject;
  subjectId: string;
}) {
  const list = useApiQuery('listThreads', {
    query: { subjectType, subjectId },
  });
  if (list.isPending) {
    return (
      <>
        <output className="sr-only">Loading questions…</output>
        <Skeleton className="h-24" />
      </>
    );
  }
  if (list.isError) {
    return (
      <ErrorState error={list.error} onRetry={() => void list.refetch()} />
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <StartThread
        subjectType={subjectType}
        subjectId={subjectId}
        canIntervene={list.data.can.intervention}
      />
      {list.data.threads.length === 0 ? (
        <EmptyState
          icon={<MessagesSquare />}
          title="No questions or comments yet"
          description="Anyone who can see this may ask about it."
        />
      ) : (
        <ol className="flex flex-col gap-4" aria-label="Threads">
          {list.data.threads.map((thread) => (
            <li key={thread.id}>
              <Thread thread={thread} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** The box to start a comment, question or intervention on a subject. */
export function StartThread({
  subjectType,
  subjectId,
  canIntervene,
}: {
  subjectType: QuestionSubject;
  subjectId: string;
  canIntervene: boolean;
}) {
  const refresh = useRefresh();
  const [kind, setKind] = useState<ThreadKind>('QUESTION');
  const [body, setBody] = useState('');
  const start = useApiMutation('startThread', {
    onSuccess: async () => {
      setBody('');
      await refresh();
    },
  });
  const kinds: ThreadKind[] = canIntervene
    ? ['QUESTION', 'COMMENT', 'INTERVENTION']
    : ['QUESTION', 'COMMENT'];
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!body.trim()) return;
    start.mutate({
      body: { subjectType, subjectId, kind, body: body.trim() },
    });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
        <Field label="Kind">
          {(control) => (
            <Select
              {...control}
              value={kind}
              onChange={(e) => setKind(e.target.value as ThreadKind)}
            >
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {THREAD_KIND_LABELS[k]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label={
            kind === 'QUESTION'
              ? 'Your question'
              : kind === 'INTERVENTION'
                ? 'What needs attention'
                : 'Your comment'
          }
          hint={KIND_HINT[kind]}
          error={start.error ? errorMessage(start.error) : undefined}
        >
          {(control) => (
            <Textarea
              {...control}
              rows={2}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          )}
        </Field>
      </div>
      <div className="flex justify-end">
        <Button
          type="submit"
          size="sm"
          loading={start.isPending}
          disabled={!body.trim()}
        >
          {kind === 'QUESTION'
            ? 'Ask'
            : kind === 'INTERVENTION'
              ? 'Raise intervention'
              : 'Comment'}
        </Button>
      </div>
    </form>
  );
}

/** One thread: what was said, by whom, the replies and what can be done. */
export function Thread({
  thread,
  showSubject = false,
}: {
  thread: ThreadView;
  showSubject?: boolean;
}) {
  const { organisation } = useSession();
  const navigate = useNavigate();
  const refresh = useRefresh();
  const [body, setBody] = useState('');
  const [replying, setReplying] = useState(false);
  const reply = useApiMutation('replyToThread', {
    onSuccess: async () => {
      setBody('');
      setReplying(false);
      await refresh();
    },
  });
  const close = useApiMutation('closeThread', { onSuccess: refresh });
  const when = (iso: string) => formatInstantDate(iso, organisation.timezone);

  return (
    <article
      className={cn(
        'rounded-md border p-3',
        thread.kind === 'INTERVENTION' && thread.status !== 'CLOSED'
          ? 'border-danger-soft bg-danger-soft/30'
          : 'border-border',
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={KIND_TONE[thread.kind]}>
          {THREAD_KIND_LABELS[thread.kind]}
        </Badge>
        {thread.status && (
          <Badge tone={STATUS_TONE[thread.status]}>
            {THREAD_STATUS_LABELS[thread.status]}
          </Badge>
        )}
        {thread.overdue && <Badge tone="danger">Overdue</Badge>}
        {showSubject && (
          <a
            href={thread.subject.link}
            onClick={(event) => {
              event.preventDefault();
              void navigate({ href: thread.subject.link });
            }}
            className="min-w-0 truncate text-sm font-medium text-primary underline-offset-2 hover:underline"
          >
            {thread.subject.label}
          </a>
        )}
      </div>
      <p className="mt-2 whitespace-pre-line text-ink">{thread.body}</p>
      <p className="mt-1 text-xs text-ink-muted">
        {thread.author?.name ?? 'Someone'}
        {thread.fromGroup && ' · from the group'} · {when(thread.at)}
        {thread.status === 'OPEN' && thread.answerBy && (
          <>
            {' · '}
            <span className={cn(thread.overdue && 'font-medium text-danger')}>
              {thread.overdue ? 'Answer was due' : 'Answer by'}{' '}
              {when(thread.answerBy)}
            </span>
          </>
        )}
      </p>

      {thread.replies.length > 0 && (
        <ol className="mt-3 flex flex-col gap-2 border-l-2 border-border pl-3 text-sm">
          {thread.replies.map((r) => (
            <li key={r.id}>
              <p className="whitespace-pre-line text-ink">{r.body}</p>
              <p className="mt-0.5 text-xs text-ink-muted">
                {r.author?.name ?? 'Someone'}
                {r.fromGroup && ' · from the group'} · {when(r.at)}
              </p>
            </li>
          ))}
        </ol>
      )}
      {thread.closedAt && (
        <p className="mt-2 text-xs text-ink-muted">
          Closed by {thread.closedBy?.name ?? 'someone'} ·{' '}
          {when(thread.closedAt)}
        </p>
      )}

      {(reply.isError || close.isError) && (
        <Alert tone="danger" className="mt-3">
          {errorMessage(reply.error ?? close.error)}
        </Alert>
      )}
      {replying ? (
        <form
          className="mt-3 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!body.trim()) return;
            reply.mutate({
              params: { id: thread.id },
              body: { body: body.trim() },
            });
          }}
        >
          <Field label="Your reply">
            {(control) => (
              <Textarea
                {...control}
                rows={2}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            )}
          </Field>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setReplying(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              loading={reply.isPending}
              disabled={!body.trim()}
            >
              Reply
            </Button>
          </div>
        </form>
      ) : (
        (thread.can.reply || thread.can.close) && (
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            {thread.can.reply && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setReplying(true)}
              >
                Reply
              </Button>
            )}
            {thread.can.close && (
              <Button
                size="sm"
                variant="secondary"
                loading={close.isPending}
                onClick={() => close.mutate({ params: { id: thread.id } })}
              >
                Close
              </Button>
            )}
          </div>
        )
      )}
    </article>
  );
}
