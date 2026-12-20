import { useQueryClient } from '@tanstack/react-query';
import { Check, Plus, X } from 'lucide-react';
import {
  type KeyboardEvent,
  type ReactNode,
  useId,
  useRef,
  useState,
} from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, errorMessage } from '@/lib/api/errors';
import type { SaveTracker } from './save-tracker';

export interface BoxItem {
  id: string;
  title: string;
  /** e.g. the code, shown before the box. */
  code?: string;
  /** False for items that cannot be removed here (e.g. a submitted initiative). */
  removable?: boolean;
  /** False for items shown but not changeable here (someone else's). */
  editable?: boolean;
  /** Shown under the box, e.g. who owns it. */
  note?: string;
  /** A marker beside the note, e.g. "To be reviewed". */
  badge?: ReactNode;
}

const newKey = () => Math.random().toString(36).slice(2);

const messageOf = (caught: unknown) =>
  caught instanceof Error && !(caught instanceof ApiError)
    ? caught.message
    : errorMessage(caught);

/**
 * One numbered text box per item, with empty boxes to fill in. Each box
 * saves when you leave it or press Enter: a filled empty box is added, a
 * changed one renamed, a cleared one removed.
 */
export function BoxList({
  label,
  items,
  minBoxes = 1,
  minLength = 2,
  placeholder,
  suggestions = [],
  tracker,
  canAdd = true,
  create,
  rename,
  remove,
}: {
  /** What one box holds, e.g. "Strategic pillar": boxes are "Strategic pillar 1"… */
  label: string;
  items: BoxItem[];
  /** Boxes shown even when empty, e.g. six pillars. */
  minBoxes?: number;
  minLength?: number;
  placeholder?: string;
  /** Examples: clicking one adds it. */
  suggestions?: string[];
  tracker: SaveTracker;
  /** False: the items are listed, with no boxes to add more. */
  canAdd?: boolean;
  create: (title: string) => Promise<unknown>;
  rename: (id: string, title: string) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
}) {
  const queryClient = useQueryClient();
  const [blanks, setBlanks] = useState<string[]>(() =>
    Array.from({ length: Math.max(minBoxes - items.length, 1) }, newKey),
  );
  const [suggesting, setSuggesting] = useState<string | null>(null);
  const [suggestionError, setSuggestionError] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  const refresh = () => queryClient.invalidateQueries();
  const save = (work: () => Promise<unknown>) =>
    tracker.track(
      (async () => {
        await work();
        await refresh();
      })(),
    );

  // A filled empty box becomes an item: drop its blank, keep one to fill.
  const filled = (key: string) =>
    setBlanks((keys) => {
      const rest = keys.filter((k) => k !== key);
      return rest.length > 0 ? rest : [newKey()];
    });

  const taken = new Set(items.map((i) => i.title.toLowerCase()));
  const offered = suggestions.filter((s) => !taken.has(s.toLowerCase()));
  const empties = canAdd ? blanks : [];

  return (
    <div className="flex flex-col gap-2">
      <ol ref={listRef} className="flex flex-col gap-2">
        {items.map((item, index) => (
          <BoxRow
            key={item.id}
            number={index + 1}
            label={label}
            code={item.code}
            initial={item.title}
            minLength={minLength}
            placeholder={placeholder}
            removable={item.removable !== false && item.editable !== false}
            readOnly={item.editable === false}
            note={item.note}
            badge={item.badge}
            listRef={listRef}
            commit={(title) =>
              title === ''
                ? save(() => remove(item.id))
                : save(() => rename(item.id, title))
            }
          />
        ))}
        {empties.map((key, index) => (
          <BoxRow
            key={key}
            number={items.length + index + 1}
            label={label}
            initial=""
            minLength={minLength}
            placeholder={placeholder}
            removable={false}
            listRef={listRef}
            commit={async (title) => {
              if (title === '') return;
              await save(() => create(title));
              filled(key);
            }}
          />
        ))}
      </ol>
      {canAdd && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button
            variant="link"
            size="sm"
            onClick={() => setBlanks((keys) => [...keys, newKey()])}
          >
            <Plus aria-hidden="true" />
            Add another box
          </Button>
          {offered.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
              <span>Examples, click to add:</span>
              {offered.map((example) => (
                <button
                  key={example}
                  type="button"
                  disabled={suggesting !== null}
                  className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-ink hover:border-primary hover:text-primary disabled:opacity-60"
                  onClick={async () => {
                    setSuggesting(example);
                    setSuggestionError(null);
                    try {
                      await save(() => create(example));
                      // It fills the first empty box.
                      setBlanks((keys) =>
                        keys.length > 1 ? keys.slice(1) : keys,
                      );
                    } catch (caught) {
                      setSuggestionError(messageOf(caught));
                    } finally {
                      setSuggesting(null);
                    }
                  }}
                >
                  {example}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {suggestionError && (
        <p role="alert" className="text-sm text-danger">
          {suggestionError}
        </p>
      )}
    </div>
  );
}

function BoxRow({
  number,
  label,
  code,
  initial,
  minLength,
  placeholder,
  removable,
  readOnly = false,
  note,
  badge,
  listRef,
  commit,
}: {
  number: number;
  label: string;
  code?: string;
  initial: string;
  minLength: number;
  placeholder?: string;
  removable: boolean;
  readOnly?: boolean;
  note?: string;
  badge?: ReactNode;
  listRef: React.RefObject<HTMLOListElement | null>;
  commit: (title: string) => Promise<unknown>;
}) {
  const id = useId();
  const [text, setText] = useState(initial);
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState<string | null>(null);

  const run = async (value: string) => {
    const title = value.trim();
    if (title === initial.trim() && initial !== '') return;
    if (title === '' && initial === '') return;
    if (title !== '' && title.length < minLength) {
      setError(`Use at least ${minLength} characters`);
      return;
    }
    setState('saving');
    setError(null);
    try {
      await commit(title);
      setState('saved');
      if (initial === '') setText('');
    } catch (caught) {
      setState('idle');
      setError(messageOf(caught));
      // A refused removal keeps the name it had.
      if (title === '') setText(initial);
    }
  };

  // Enter saves and moves on to the next box, never submitting the step.
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const inputs = [
      ...(listRef.current?.querySelectorAll<HTMLInputElement>('input') ?? []),
    ];
    const next = inputs[inputs.indexOf(event.currentTarget) + 1];
    if (next) next.focus();
    else event.currentTarget.blur();
  };

  const name = `${label} ${number}`;
  return (
    <li className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="w-6 shrink-0 text-right text-sm text-ink-subtle"
        >
          {number}
        </span>
        <label htmlFor={id} className="sr-only">
          {name}
        </label>
        <div className="relative flex-1">
          {code && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-mono text-xs text-ink-muted"
            >
              {code}
            </span>
          )}
          <Input
            id={id}
            value={text}
            maxLength={200}
            placeholder={placeholder}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            aria-busy={state === 'saving' || undefined}
            readOnly={readOnly}
            className="pr-9"
            // Room for the code before the text, however long it is.
            style={
              code
                ? { paddingLeft: `calc(1.25rem + ${code.length + 1}ch)` }
                : undefined
            }
            onChange={(e) => {
              setText(e.target.value);
              setState('idle');
            }}
            onBlur={(e) => void run(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <span className="absolute top-1/2 right-3 -translate-y-1/2">
            {state === 'saving' ? (
              <Spinner size="sm" label={null} />
            ) : state === 'saved' && initial !== '' ? (
              <Check aria-label="Saved" className="size-4 text-success" />
            ) : null}
          </span>
        </div>
        {removable ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove ${initial}`}
            onClick={() => {
              setText('');
              void run('');
            }}
          >
            <X />
          </Button>
        ) : (
          <span className="size-9 shrink-0" />
        )}
      </div>
      {(note || badge) && (
        <p className="flex flex-wrap items-center gap-2 pl-8 text-xs text-ink-muted">
          {badge}
          {note}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="pl-8 text-sm text-danger">
          {error}
        </p>
      )}
    </li>
  );
}
