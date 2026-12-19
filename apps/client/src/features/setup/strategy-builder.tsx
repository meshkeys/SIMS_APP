import type {
  FrameworkTemplate,
  InitiativeDetail,
  MapElement,
  OnboardingState,
} from '@sims/contracts';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import {
  type KeyboardEvent,
  type ReactNode,
  useId,
  useRef,
  useState,
} from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form';
import { request } from '@/lib/api/client';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { apiKey, useApiQuery } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import type { DraftLevel } from './framework-step';
import { guidanceFor } from './level-guidance';

export type Plan = NonNullable<OnboardingState['plan']>;
type Terms = OnboardingState['organisation']['terminology'];
type Tone = 'info' | 'warning' | 'success' | 'neutral';
interface Option {
  id: string;
  label: string;
}

/**
 * A name as it reads mid-sentence: "Strategic pillar" → "strategic pillar",
 * but acronyms stay as they are ("KPI", "OKR").
 */
const asNoun = (name: string) =>
  name
    .split(' ')
    .map((word) => (word === word.toUpperCase() ? word : word.toLowerCase()))
    .join(' ');

/** What each kind of row means, shown above the rows. */
export function KindsLegend() {
  return (
    <dl className="grid gap-2 rounded-md bg-surface-muted p-3 text-xs text-ink-muted sm:grid-cols-2">
      <div>
        <dt className="inline font-semibold text-primary">Strategy</dt>{' '}
        <dd className="inline">
          levels describe direction, e.g. pillars and the objectives under them.
        </dd>
      </div>
      <div>
        <dt className="inline font-semibold text-warning">Measure</dt>{' '}
        <dd className="inline">
          holds baselines, targets and actuals (strategic impact).
        </dd>
      </div>
      <div>
        <dt className="inline font-semibold text-success">Delivery</dt>{' '}
        <dd className="inline">is the work that delivers an objective.</dd>
      </div>
      <div>
        <dt className="inline font-semibold text-ink">Tracking</dt>{' '}
        <dd className="inline">
          milestones and tasks drive execution progress and RAG status.
        </dd>
      </div>
    </dl>
  );
}

/**
 * Every row of the framework with the items in it: each strategy level
 * with its elements (with what to type, and examples), then, folded away
 * as optional, KPIs, initiatives, milestones and tasks. Items are saved as
 * they are added; `ensureSaved` first saves the level names when they
 * changed, since items hang off saved levels.
 */
export function StrategyBuilder({
  template,
  plan,
  levels,
  terms,
  errors,
  onRenameLevel,
  onRemoveLevel,
  onAddLevel,
  canAddLevel,
  onRenameTerm,
  ensureSaved,
}: {
  template: FrameworkTemplate;
  plan: Plan | null;
  levels: DraftLevel[];
  terms: Terms;
  errors: Record<string, string>;
  onRenameLevel: (index: number, label: string) => void;
  onRemoveLevel?: (index: number) => void;
  onAddLevel: () => void;
  canAddLevel: boolean;
  onRenameTerm: (key: keyof Terms, value: string) => void;
  ensureSaved: () => Promise<Plan>;
}) {
  const data = usePlanItems(plan);
  const elementsAt = (levelId: string | undefined) =>
    levelId ? data.elements.filter((e) => e.levelId === levelId) : [];
  const elementOption = (e: MapElement): Option => ({
    id: e.id,
    label: `${e.code} · ${e.title}`,
  });
  const kpiLevelIds = new Set(
    (plan?.levels ?? []).filter((l) => l.allowsKpis).map((l) => l.id),
  );
  const kpiParents = data.elements
    .filter((e) => kpiLevelIds.has(e.levelId))
    .map(elementOption);
  const deepestId = plan?.levels.at(-1)?.id;
  const initiativeParents = (
    elementsAt(deepestId).length ? elementsAt(deepestId) : data.elements
  ).map(elementOption);
  const milestoneParents = data.initiatives.map((i) => ({
    id: i.id,
    label: `${i.code} · ${i.title}`,
  }));
  const milestones = data.initiatives.flatMap((i) =>
    i.milestones.map((m) => ({ ...m, initiative: i })),
  );
  const taskParents = milestones.map((m) => ({
    id: m.id,
    label: `${m.initiative.code} · ${m.title}`,
  }));
  const plural = asNoun;
  const taskCount = milestones.reduce((n, m) => n + m.tasks.length, 0);
  const optionalCount =
    data.kpis.length + data.initiatives.length + milestones.length;
  // Folded away until wanted, or open when something optional is there,
  // until the person opens or closes it themselves.
  const [toggled, setToggled] = useState<boolean | null>(null);
  const optionalOpen = toggled ?? optionalCount > 0;

  return (
    <div className="flex flex-col gap-3">
      {levels.map((level, index) => {
        const parentLevel = index > 0 ? levels[index - 1] : undefined;
        const items = elementsAt(level.id);
        const parents = parentLevel ? elementsAt(parentLevel.id) : [];
        const parentTitle = (id: string | null) =>
          data.elements.find((e) => e.id === id)?.title;
        const name = level.label || `level ${index + 1}`;
        const guidance = guidanceFor(template, index, levels.length);
        const taken = new Set(items.map((e) => e.title.toLowerCase()));
        return (
          <Section
            key={level.key}
            number={index + 1}
            nameLabel={`Level ${index + 1} name`}
            name={level.label}
            onRename={(value) => onRenameLevel(index, value)}
            kind="Strategy"
            tone="info"
            nameError={errors[`levels.${index}.label`]}
            onRemove={onRemoveLevel ? () => onRemoveLevel(index) : undefined}
            removeLabel={`Remove ${level.label || `level ${index + 1}`}`}
            hint={guidance.what}
          >
            <ItemList
              items={items.map((e) => ({
                id: e.id,
                code: e.code,
                title: e.title,
                note:
                  index > 0 && e.parentId
                    ? `under ${parentTitle(e.parentId)}`
                    : undefined,
              }))}
              remove={(id) => request('deleteElement', { params: { id } })}
            />
            <AddRow
              what={name}
              count={items.length}
              suggestions={guidance.examples.filter(
                (example) => !taken.has(example.toLowerCase()),
              )}
              parents={
                parentLevel
                  ? {
                      label: parentLevel.label,
                      options: parents.map(elementOption),
                    }
                  : undefined
              }
              blocked={
                parentLevel && parents.length === 0
                  ? `Add a ${plural(parentLevel.label || 'item')} above first.`
                  : undefined
              }
              create={async ({ title, parentId }) => {
                const saved = await ensureSaved();
                await request('createElement', {
                  params: { id: saved.id },
                  body: { title, ...(parentId ? { parentId } : {}) },
                });
              }}
            />
          </Section>
        );
      })}

      <Button
        variant="secondary"
        className="self-start"
        disabled={!canAddLevel}
        onClick={onAddLevel}
      >
        <Plus aria-hidden="true" />
        Add a strategy level
      </Button>

      <details
        open={optionalOpen}
        onToggle={(e) => {
          // Fires for our own changes to `open` too: only record real ones.
          if (e.currentTarget.open !== optionalOpen)
            setToggled(e.currentTarget.open);
        }}
        className="rounded-md border border-dashed border-border-strong p-3"
      >
        <summary className="cursor-pointer text-sm font-medium text-ink">
          Optional now: {plural(terms.kpi || 'KPI')}s,{' '}
          {plural(terms.initiative || 'initiative')}s, milestones and tasks
        </summary>
        <p className="mt-1 text-xs text-ink-muted">
          Skip this if you like. You can add them any time later, from the
          Strategy map and Initiatives pages.
        </p>
        <div className="mt-3 flex flex-col gap-3">
          <Section
            number={levels.length + 1}
            nameLabel="What you call KPIs"
            name={terms.kpi}
            onRename={(value) => onRenameTerm('kpi', value)}
            kind="Measure"
            tone="warning"
            nameError={errors['terminology.kpi']}
          >
            <ItemList
              items={data.kpis.map((k) => ({
                id: k.id,
                code: k.code,
                title: `${k.name} (${k.unit})`,
                note: `under ${k.element.title}`,
              }))}
              remove={(id) => request('deleteKpi', { params: { id } })}
            />
            <AddRow
              what={terms.kpi || 'KPI'}
              count={data.kpis.length}
              unit
              parents={{
                label: levels.find((l) => l.allowsKpis)?.label ?? 'Objective',
                options: kpiParents,
              }}
              blocked={
                kpiParents.length === 0
                  ? `Add a ${plural(levels.find((l) => l.allowsKpis)?.label ?? 'objective')} first: KPIs measure it.`
                  : undefined
              }
              create={async ({ title, parentId, unit }) => {
                await ensureSaved();
                await request('createKpi', {
                  params: { elementId: parentId! },
                  body: { name: title, unit: unit! },
                });
              }}
            />
          </Section>

          <Section
            number={levels.length + 2}
            nameLabel="What you call initiatives"
            name={terms.initiative}
            onRename={(value) => onRenameTerm('initiative', value)}
            kind="Delivery"
            tone="success"
            nameError={errors['terminology.initiative']}
          >
            <ItemList
              items={data.initiatives.map((i) => ({
                id: i.id,
                code: i.code,
                title: i.title,
                note:
                  i.status === 'DRAFT'
                    ? 'draft'
                    : i.status.toLowerCase().replace('_', ' '),
                removable: i.status === 'DRAFT',
              }))}
              remove={(id) => request('deleteInitiative', { params: { id } })}
            />
            <AddRow
              what={terms.initiative || 'Initiative'}
              count={data.initiatives.length}
              minLength={3}
              parents={{
                label: plan?.levels.at(-1)?.label ?? 'Objective',
                options: initiativeParents,
              }}
              blocked={
                initiativeParents.length === 0
                  ? 'Add your strategy items above first: each initiative delivers one.'
                  : undefined
              }
              create={async ({ title, parentId }) => {
                const saved = await ensureSaved();
                await request('createInitiative', {
                  body: {
                    title,
                    status: 'DRAFT',
                    planId: saved.id,
                    objectives: [
                      { elementId: parentId!, weight: 100, isPrimary: true },
                    ],
                  },
                });
              }}
            />
          </Section>

          <Section
            number={levels.length + 3}
            nameLabel="What you call milestones"
            name={terms.milestone}
            onRename={(value) => onRenameTerm('milestone', value)}
            kind="Tracking"
            tone="neutral"
            nameError={errors['terminology.milestone']}
          >
            <ItemList
              items={milestones.map((m) => ({
                id: m.id,
                title: m.title,
                note: `${m.initiative.code}, due ${m.baselineDate}`,
              }))}
              remove={(id) => request('deleteMilestone', { params: { id } })}
            />
            <AddRow
              what={terms.milestone || 'Milestone'}
              count={milestones.length}
              minLength={2}
              dueDate
              defaultParent="last"
              parents={{
                label: terms.initiative || 'Initiative',
                options: milestoneParents,
              }}
              blocked={
                milestoneParents.length === 0
                  ? `Add an ${plural(terms.initiative || 'initiative')} first.`
                  : undefined
              }
              create={async ({ title, parentId, dueDate }) => {
                await request('addMilestone', {
                  params: { id: parentId! },
                  // Equal shares until weights are set on the initiative page.
                  body: { title, weight: 1, baselineDate: dueDate! },
                });
              }}
            />
          </Section>

          <Section
            number={levels.length + 4}
            nameLabel="What you call tasks"
            name={terms.task}
            onRename={(value) => onRenameTerm('task', value)}
            kind="Tracking"
            tone="neutral"
            nameError={errors['terminology.task']}
          >
            <ItemList
              items={milestones.flatMap((m) =>
                m.tasks.map((t) => ({
                  id: t.id,
                  title: t.title,
                  note: `for ${m.title}`,
                })),
              )}
              remove={(id) => request('deleteTask', { params: { id } })}
            />
            <AddRow
              defaultParent="last"
              what={terms.task || 'Task'}
              count={taskCount}
              minLength={2}
              parents={{
                label: terms.milestone || 'Milestone',
                options: taskParents,
              }}
              blocked={
                taskParents.length === 0
                  ? `Add a ${plural(terms.milestone || 'milestone')} first.`
                  : undefined
              }
              create={async ({ title, parentId }) => {
                await request('addTask', {
                  params: { id: parentId! },
                  body: { title },
                });
              }}
            />
          </Section>
        </div>
      </details>

      {data.error && (
        <p role="alert" className="text-sm text-danger">
          Some of your items could not be loaded: {errorMessage(data.error)}
        </p>
      )}
    </div>
  );
}

/** Everything already in the plan: elements, KPIs, draft initiatives and their work. */
function usePlanItems(plan: Plan | null) {
  const planId = plan?.id ?? '';
  const enabled = Boolean(plan);
  const map = useApiQuery(
    'getStrategyMap',
    { params: { id: planId } },
    { enabled },
  );
  const kpis = useApiQuery(
    'listKpis',
    { params: { planId }, query: {} },
    { enabled },
  );
  const register = useApiQuery(
    'listInitiatives',
    { query: { tab: 'pipeline', planId, pageSize: 100, sort: 'code' } },
    { enabled },
  );
  const details = useQueries({
    queries: (register.data?.items ?? []).map((item) => ({
      queryKey: apiKey('getInitiative', { params: { id: item.id } }),
      queryFn: () => request('getInitiative', { params: { id: item.id } }),
    })),
  });
  return {
    elements: map.data?.elements ?? [],
    kpis: kpis.data ?? [],
    initiatives: details
      .map((d) => d.data)
      .filter((d): d is InitiativeDetail => d !== undefined),
    error: map.error ?? kpis.error ?? register.error ?? null,
  };
}

/** One row of the framework: its name, what kind it is, and its items. */
function Section({
  number,
  nameLabel,
  name,
  onRename,
  kind,
  tone,
  nameError,
  onRemove,
  removeLabel,
  hint,
  children,
}: {
  number: number;
  nameLabel: string;
  name: string;
  onRename: (value: string) => void;
  kind: string;
  tone: Tone;
  nameError?: string;
  onRemove?: () => void;
  removeLabel?: string;
  /** What belongs at this level, in a sentence. */
  hint?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-label={`${kind}: ${name || nameLabel}`}
      className={cn(
        'flex flex-col gap-3 rounded-md border border-border p-3',
        kind === 'Strategy' ? 'bg-surface' : 'bg-surface-muted',
      )}
    >
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="w-4 text-xs text-ink-subtle">
          {number}
        </span>
        <label htmlFor={id} className="sr-only">
          {nameLabel}
        </label>
        <Input
          id={id}
          value={name}
          maxLength={60}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? `${id}-error` : undefined}
          onChange={(e) => onRename(e.target.value)}
        />
        <Badge tone={tone}>{kind}</Badge>
        {onRemove ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={removeLabel}
            onClick={onRemove}
          >
            <X />
          </Button>
        ) : (
          <span className="size-9 shrink-0" />
        )}
      </div>
      {nameError && (
        <p id={`${id}-error`} className="pl-7 text-sm text-danger">
          {nameError}
        </p>
      )}
      {hint && <p className="pl-7 text-sm text-ink-muted">{hint}</p>}
      <div className="flex flex-col gap-2 pl-7">{children}</div>
    </section>
  );
}

interface Item {
  id: string;
  code?: string;
  title: string;
  note?: string;
  removable?: boolean;
}

function ItemList({
  items,
  remove,
}: {
  items: Item[];
  remove: (id: string) => Promise<unknown>;
}) {
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) => (
        <ItemRow key={item.id} item={item} remove={remove} />
      ))}
    </ul>
  );
}

function ItemRow({
  item,
  remove,
}: {
  item: Item;
  remove: (id: string) => Promise<unknown>;
}) {
  const queryClient = useQueryClient();
  const removal = useAction(async () => {
    await remove(item.id);
    await queryClient.invalidateQueries();
  });
  return (
    <li className="flex flex-col">
      <div className="flex items-center gap-2 rounded-md bg-surface px-2 py-1">
        {item.code && (
          <span className="w-14 shrink-0 font-mono text-xs text-ink-muted">
            {item.code}
          </span>
        )}
        <span className="flex-1 text-sm text-ink">{item.title}</span>
        {item.note && (
          <span className="text-xs text-ink-muted">{item.note}</span>
        )}
        {item.removable !== false && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove ${item.title}`}
            loading={removal.pending}
            onClick={() => void removal.run()}
          >
            <X />
          </Button>
        )}
      </div>
      {removal.error && (
        <p role="alert" className="text-sm text-danger">
          {removal.error}
        </p>
      )}
    </li>
  );
}

interface NewItem {
  title: string;
  parentId?: string;
  unit?: string;
  dueDate?: string;
}

/** "+ Add another …": a title, and where it belongs when that matters. */
function AddRow({
  what,
  count,
  parents,
  blocked,
  unit = false,
  dueDate = false,
  minLength = 1,
  defaultParent = 'first',
  suggestions = [],
  create,
}: {
  what: string;
  count: number;
  parents?: { label: string; options: Option[] };
  blocked?: string;
  unit?: boolean;
  dueDate?: boolean;
  minLength?: number;
  /** Which parent is preselected: the first, or the one added last. */
  defaultParent?: 'first' | 'last';
  /** Examples that fill in the title when clicked. */
  suggestions?: string[];
  create: (item: NewItem) => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [parentId, setParentId] = useState('');
  const [unitValue, setUnitValue] = useState('');
  const [due, setDue] = useState('');
  const queryClient = useQueryClient();
  const ids = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const name = asNoun(what);
  const action = count > 0 ? `Add another ${name}` : `Add ${name}`;
  const chosenParent =
    parents?.options.find((o) => o.id === parentId)?.id ??
    (defaultParent === 'last'
      ? parents?.options.at(-1)?.id
      : parents?.options[0]?.id);

  const saving = useAction(async () => {
    await create({
      title: title.trim(),
      parentId: chosenParent,
      unit: unitValue.trim() || undefined,
      dueDate: due || undefined,
    });
    setTitle('');
    setUnitValue('');
    setDue('');
    await queryClient.invalidateQueries();
  });

  if (blocked) return <p className="text-xs text-ink-muted">{blocked}</p>;

  const problem =
    title.trim().length > 0 && title.trim().length < minLength
      ? `Use at least ${minLength} characters`
      : null;
  const ready =
    title.trim().length >= minLength &&
    (!unit || unitValue.trim().length > 0) &&
    (!dueDate || due !== '');

  // Enter adds the item, and never submits the whole step.
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (ready) void saving.run();
  };

  return (
    <div className="flex flex-col gap-1">
      {/* A fieldset, not a form: a form inside the step's form is not valid HTML. */}
      <fieldset className="flex flex-wrap items-center gap-2">
        <legend className="sr-only">{action}</legend>
        <label htmlFor={`${ids}-title`} className="sr-only">
          {action}
        </label>
        <Input
          ref={titleRef}
          id={`${ids}-title`}
          onKeyDown={onKeyDown}
          value={title}
          maxLength={200}
          placeholder={`New ${name}`}
          className="min-w-48 flex-1"
          onChange={(e) => setTitle(e.target.value)}
        />
        {unit && (
          <>
            <label htmlFor={`${ids}-unit`} className="sr-only">
              Unit for the new {name}
            </label>
            <Input
              id={`${ids}-unit`}
              onKeyDown={onKeyDown}
              value={unitValue}
              maxLength={30}
              placeholder="Unit, e.g. %"
              className="w-32"
              onChange={(e) => setUnitValue(e.target.value)}
            />
          </>
        )}
        {dueDate && (
          <>
            <label htmlFor={`${ids}-due`} className="sr-only">
              Due date for the new {name}
            </label>
            <Input
              id={`${ids}-due`}
              onKeyDown={onKeyDown}
              type="date"
              value={due}
              className="w-40"
              onChange={(e) => setDue(e.target.value)}
            />
          </>
        )}
        {parents && (
          <>
            <label htmlFor={`${ids}-parent`} className="sr-only">
              {parents.label} for the new {name}
            </label>
            <Select
              id={`${ids}-parent`}
              value={chosenParent ?? ''}
              className="w-56"
              onChange={(e) => setParentId(e.target.value)}
            >
              {parents.options.map((option) => (
                <option key={option.id} value={option.id}>
                  Under {option.label}
                </option>
              ))}
            </Select>
          </>
        )}
        <Button
          variant="secondary"
          loading={saving.pending}
          disabled={!ready}
          onClick={() => void saving.run()}
        >
          <Plus aria-hidden="true" />
          {action}
        </Button>
      </fieldset>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
          <span>Examples, click to use:</span>
          {suggestions.map((example) => (
            <button
              key={example}
              type="button"
              className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-ink hover:border-primary hover:text-primary"
              onClick={() => {
                setTitle(example);
                titleRef.current?.focus();
              }}
            >
              {example}
            </button>
          ))}
        </div>
      )}
      {(problem ?? saving.error) && (
        <p role="alert" className="text-sm text-danger">
          {problem ?? saving.error}
        </p>
      )}
    </div>
  );
}

/** A small async action with pending and error state, for calls made in sequence. */
function useAction(action: () => Promise<void>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return {
    pending,
    error,
    run: async () => {
      setPending(true);
      setError(null);
      try {
        await action();
      } catch (caught) {
        // Our own checks (e.g. "name the levels first") say what to do.
        setError(
          caught instanceof Error && !(caught instanceof ApiError)
            ? caught.message
            : errorMessage(caught),
        );
      } finally {
        setPending(false);
      }
    },
  };
}
