import {
  type CommentKind,
  type ConversationUpdate,
  UPDATE_STEP_LABELS,
} from '@sims/contracts';
import { MessagesSquare } from 'lucide-react';
import { useSession } from '@/auth/use-auth';
import { Badge, HealthBadge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { StartThread, Thread } from '@/features/questions/threads-panel';
import { useApiQuery } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import { formatInstantDate, formatPercent } from '@/lib/format';

const COMMENT_LABEL: Record<CommentKind, string> = {
  COMMENT: '',
  CHALLENGE: 'Challenge · ',
  RESPONSE: 'Response · ',
  QUESTION: 'Question · ',
  INTERVENTION: 'Intervention · ',
};

/**
 * An initiative's conversation (slice 59, ADR-082): each monthly update as
 * it comes in, with the review that followed, and the comments, questions
 * and interventions from the MD, the Board and management, oldest first, as
 * one stream. The box to add to it sits at the bottom.
 */
export function ConversationCard({ initiativeId }: { initiativeId: string }) {
  const conversation = useApiQuery('getInitiativeConversation', {
    params: { id: initiativeId },
  });
  return (
    <Card aria-labelledby="initiative-conversation">
      <CardHeader
        titleId="initiative-conversation"
        title="Conversation"
        description="Monthly updates and their review by the Strategy Office, with comments and questions from the MD, the Board and management. Comments change nothing here; management answers questions and the asker closes them."
      />
      <CardBody>
        {conversation.isPending ? (
          <>
            <output className="sr-only">Loading the conversation…</output>
            <Skeleton className="h-32" />
          </>
        ) : conversation.isError ? (
          <ErrorState
            error={conversation.error}
            onRetry={() => void conversation.refetch()}
          />
        ) : (
          <div className="flex flex-col gap-5">
            {conversation.data.items.length === 0 ? (
              <EmptyState
                icon={<MessagesSquare />}
                title="Nothing yet"
                description="Updates appear here once they are submitted. Anyone who can see this initiative may comment or ask about it."
              />
            ) : (
              <ol className="flex flex-col gap-4" aria-label="Conversation">
                {conversation.data.items.map((item) => (
                  <li key={item.type === 'UPDATE' ? item.id : item.thread.id}>
                    {item.type === 'UPDATE' ? (
                      <UpdateEntry update={item} />
                    ) : (
                      <Thread thread={item.thread} />
                    )}
                  </li>
                ))}
              </ol>
            )}
            <div className="border-t border-border pt-4">
              <StartThread
                subjectType="INITIATIVE"
                subjectId={initiativeId}
                canIntervene={conversation.data.can.intervention}
              />
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

/** One monthly update, its review steps and the talk on it. */
function UpdateEntry({ update }: { update: ConversationUpdate }) {
  const { organisation } = useSession();
  const when = (iso: string) => formatInstantDate(iso, organisation.timezone);
  return (
    <article
      aria-label={`Update for ${update.period.name}`}
      className="rounded-md border border-border bg-surface-muted/40 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="info">Update · {update.period.name}</Badge>
        <HealthBadge health={update.health} />
        {update.needsDecision && <Badge tone="warning">Needs a decision</Badge>}
      </div>
      <p className="mt-2 text-sm text-ink">
        Progress {formatPercent(update.claimedProgress)}
        {update.verifiedProgress !== null &&
          update.verifiedProgress !== update.claimedProgress &&
          ` · verified at ${formatPercent(update.verifiedProgress)}`}
      </p>
      {update.narrative && (
        <p className="mt-1 whitespace-pre-line text-ink">{update.narrative}</p>
      )}
      {update.nextSteps && (
        <p className="mt-1 whitespace-pre-line text-sm text-ink-muted">
          <span className="font-medium text-ink">Next: </span>
          {update.nextSteps}
        </p>
      )}
      <p className="mt-1 text-xs text-ink-muted">
        {update.author?.name ?? 'Someone'} · {when(update.at)}
      </p>

      {update.steps.length > 1 && (
        <ol
          aria-label="Review"
          className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted"
        >
          {update.steps.slice(1).map((s) => (
            <li key={s.step}>
              ✓ {UPDATE_STEP_LABELS[s.step]} · {when(s.at)}
            </li>
          ))}
        </ol>
      )}

      {update.comments.length > 0 && (
        <ol className="mt-3 flex flex-col gap-2 border-l-2 border-border pl-3 text-sm">
          {update.comments.map((c) => (
            <li
              key={c.id}
              className={cn(
                c.kind === 'CHALLENGE' && 'rounded-md bg-warning-soft p-2',
              )}
            >
              <p className="whitespace-pre-line text-ink">{c.body}</p>
              <p className="mt-0.5 text-xs text-ink-muted">
                {COMMENT_LABEL[c.kind]}
                {c.author?.name ?? 'Someone'} · {when(c.at)}
              </p>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}
