import { THREAD_STATUS_LABELS, type ThreadStatus } from '@sims/contracts';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { MessagesSquare } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Card, CardBody } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { useApiQuery } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import { Thread } from './threads-panel';

const route = getRouteApi('/app/questions');

const FILTERS: { value: ThreadStatus | 'ALL'; label: string }[] = [
  { value: 'OPEN', label: THREAD_STATUS_LABELS.OPEN },
  { value: 'ANSWERED', label: THREAD_STATUS_LABELS.ANSWERED },
  { value: 'CLOSED', label: THREAD_STATUS_LABELS.CLOSED },
  { value: 'ALL', label: 'All' },
];

const EMPTY: Record<ThreadStatus | 'ALL', string> = {
  OPEN: 'Every question has an answer.',
  ANSWERED: 'No answered questions are waiting to be closed.',
  CLOSED: 'No question has been closed yet.',
  ALL: 'Questions and interventions on the plan, its pillars and objectives, and initiatives appear here.',
};

/**
 * Board questions (slice 56b, ADR-070): every question and intervention on
 * something the reader can see, by where it stands, so none is left
 * unanswered between board meetings.
 */
export function QuestionsPage() {
  const { status = 'OPEN' } = route.useSearch();
  const navigate = useNavigate();
  const log = useApiQuery('getQuestionLog', { query: { status } });

  const counts = log.data?.counts;
  const countOf = (value: ThreadStatus | 'ALL') =>
    !counts
      ? null
      : value === 'ALL'
        ? counts.OPEN + counts.ANSWERED + counts.CLOSED
        : counts[value];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Board questions"
        description={`Questions and interventions from the Board and management, on anything you can see. Management answers${
          log.data
            ? `, a question within ${log.data.answerWithinDays.question} days and an intervention within ${log.data.answerWithinDays.intervention}`
            : ''
        }; whoever asked closes it.`}
      />
      {counts && counts.interventions > 0 && (
        <Alert tone="danger" title="Interventions">
          {counts.interventions === 1
            ? 'One intervention is still open.'
            : `${counts.interventions} interventions are still open.`}{' '}
          They need the MD/CEO’s attention as well as an answer.
        </Alert>
      )}
      {counts && counts.overdue > 0 && (
        <Alert tone="warning" title="Overdue">
          {counts.overdue === 1
            ? 'One question has waited longer than its answer time.'
            : `${counts.overdue} questions have waited longer than their answer time.`}{' '}
          The MD/CEO and the Strategy Office have been told.
        </Alert>
      )}
      <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
        {FILTERS.map((filter) => {
          const count = countOf(filter.value);
          const active = filter.value === status;
          return (
            <button
              key={filter.value}
              type="button"
              aria-pressed={active}
              onClick={() =>
                void navigate({
                  to: '/questions',
                  search:
                    filter.value === 'OPEN' ? {} : { status: filter.value },
                  replace: true,
                })
              }
              className={cn(
                'rounded-full border px-3 py-1.5 text-sm transition-colors',
                active
                  ? 'border-primary bg-primary-soft font-semibold text-primary'
                  : 'border-border text-ink-muted hover:text-ink',
              )}
            >
              {filter.label}
              {count !== null && ` · ${count}`}
            </button>
          );
        })}
      </nav>
      {log.isPending ? (
        <>
          <output className="sr-only">Loading questions…</output>
          <Skeleton className="h-64" />
        </>
      ) : log.isError ? (
        <Card>
          <ErrorState error={log.error} onRetry={() => void log.refetch()} />
        </Card>
      ) : log.data.items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<MessagesSquare />}
            title="Nothing here"
            description={EMPTY[status]}
          />
        </Card>
      ) : (
        <Card>
          <CardBody>
            <ol className="flex flex-col gap-4" aria-label="Questions">
              {log.data.items.map((thread) => (
                <li key={thread.id}>
                  <Thread thread={thread} showSubject />
                </li>
              ))}
            </ol>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
