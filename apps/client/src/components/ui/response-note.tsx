import type { LatestResponse } from '@sims/contracts';
import { MessageSquareText } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useSession } from '@/auth/use-auth';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form';
import { errorMessage } from '@/lib/api/errors';
import { formatDeadline } from '@/lib/format';

const MAX = 2000;

/**
 * The latest response on a task, project task, action item or initiative
 * (slice 49a): one note, replaced by the next, with who wrote it and when.
 * Earlier responses stay in the audit log.
 */
export function ResponseNote({
  title,
  response,
  canRespond,
  pending,
  error,
  onSave,
}: {
  /** What it is a response on, for screen readers. */
  title: string;
  response: LatestResponse | null;
  canRespond: boolean;
  pending: boolean;
  error: unknown;
  /** Null clears it; call `done` once saved. */
  onSave: (response: string | null, done: () => void) => void;
}) {
  const { organisation } = useSession();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');

  const open = () => {
    setText(response?.text ?? '');
    setEditing(true);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave(text.trim() || null, () => setEditing(false));
  };

  if (editing)
    return (
      <form onSubmit={submit} noValidate className="flex flex-col gap-2">
        <Textarea
          aria-label={`Latest response on ${title}`}
          rows={3}
          maxLength={MAX}
          value={text}
          placeholder="Where it stands, what is blocking it, what happens next"
          onChange={(event) => setText(event.target.value)}
        />
        {Boolean(error) && (
          <p role="alert" className="text-xs text-danger">
            {errorMessage(error)}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" loading={pending}>
            Save response
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setEditing(false)}
          >
            Cancel
          </Button>
          {response && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => onSave(null, () => setEditing(false))}
            >
              Clear it
            </Button>
          )}
          <span className="ml-auto text-xs text-ink-muted">
            {text.length}/{MAX} · replaces the last response
          </span>
        </div>
      </form>
    );

  if (!response)
    return canRespond ? (
      <button
        type="button"
        onClick={open}
        className="flex w-fit items-center gap-1 text-xs font-medium text-primary hover:underline"
      >
        <MessageSquareText aria-hidden="true" className="size-3.5" />
        Add a response
      </button>
    ) : null;

  return (
    <div className="rounded-md border border-border bg-surface-muted px-3 py-2 text-sm">
      <p className="flex flex-wrap items-center gap-x-1 text-xs text-ink-muted">
        <MessageSquareText aria-hidden="true" className="size-3.5" />
        <span className="font-medium text-ink">Latest response</span>
        <span>
          · {response.by?.name ?? 'Someone who has left'},{' '}
          {formatDeadline(response.at, organisation.timezone)}
        </span>
        {canRespond && (
          <button
            type="button"
            onClick={open}
            aria-label={`Update the response on ${title}`}
            className="ml-auto font-medium text-primary hover:underline"
          >
            Update
          </button>
        )}
      </p>
      <p className="mt-1 whitespace-pre-line break-words text-ink">
        {response.text}
      </p>
    </div>
  );
}
