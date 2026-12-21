import {
  type MapElement,
  STRATEGY_EDITOR_ROLES,
  type StrategyMap,
} from '@sims/contracts';
import { getRouteApi, Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { useSession } from '@/auth/use-auth';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Meter } from '@/components/ui/meter';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { hasAnyRole } from '@/lib/access';
import { useApiQuery } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import {
  formatDate,
  formatInstantDate,
  formatKpiValue,
  formatPercent,
  plural,
} from '@/lib/format';
import { OBJECTIVE_HEALTH_WORDS } from '@/lib/health';
import { AddElementDialog } from './add-element-dialog';
import { ElementPanel } from './element-panel';

const route = getRouteApi('/app/strategy');

const HEALTH_DOT = {
  GREEN: 'bg-success-dot',
  AMBER: 'bg-warning-dot',
  RED: 'bg-danger-dot',
  UNKNOWN: 'bg-neutral-dot',
} as const;

/** "From strategy to execution": the plan as a map, top level to objectives. */
export function StrategyMapPage() {
  const { element: selectedId } = route.useSearch();
  const session = useSession();
  const map = useApiQuery('getCurrentStrategyMap', {});
  // Where a new element goes: null = top level, an id = under that element.
  const [adding, setAdding] = useState<{ parentId: string | null } | null>(
    null,
  );
  const canEdit = hasAnyRole(session, STRATEGY_EDITOR_ROLES);

  if (map.isPending) return <MapSkeleton />;
  if (map.isError) {
    if (map.error.code === 'NO_PLAN') {
      return (
        <div className="flex flex-col gap-6">
          <PageHeader title="Strategy map" />
          <Card>
            <EmptyState
              title="No strategic plan yet"
              description="Once the Strategy Office sets up the plan, its pillars, objectives and KPIs appear here."
            />
          </Card>
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Strategy map" />
        <Card>
          <ErrorState error={map.error} onRetry={() => void map.refetch()} />
        </Card>
      </div>
    );
  }

  const { plan, levels } = map.data;
  const top = levels[0];
  const second = levels[1];
  const timeZone = session.organisation.timezone;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={
          <>
            Strategy map · {plan.name} · v{plan.version}
            {plan.approvedAt &&
              ` approved ${formatInstantDate(plan.approvedAt, timeZone)}`}
          </>
        }
        title="From strategy to execution"
        documentTitle="Strategy map"
        description={`${[...levels.map((l) => l.label), 'KPI', 'initiative'].join(' → ')}. Select any ${top?.label.toLowerCase() ?? 'element'} or ${(second ?? top)?.label.toLowerCase() ?? 'element'} to see what is delivering it.`}
      />

      <AspirationBanner map={map.data} />

      <StrategyTree
        map={map.data}
        selectedId={selectedId}
        canEdit={canEdit}
        onAdd={(parentId) => setAdding({ parentId })}
      />

      {selectedId ? (
        <ElementPanel
          key={selectedId}
          elementId={selectedId}
          map={map.data}
          canEdit={canEdit}
          onAddChild={(parentId) => setAdding({ parentId })}
        />
      ) : (
        <Card>
          <EmptyState
            title={`Select any ${top?.label.toLowerCase() ?? 'element'} or ${(second ?? top)?.label.toLowerCase() ?? 'element'} to see what is delivering it`}
            description={`Its ${second ? `${second.pluralLabel.toLowerCase()}, ` : ''}KPIs and initiatives appear here, where you can also edit or delete it.`}
          />
        </Card>
      )}

      {adding && (
        <AddElementDialog
          map={map.data}
          parentId={adding.parentId}
          onClose={() => setAdding(null)}
        />
      )}

      <p className="text-xs text-ink-subtle">
        Plan period {formatDate(plan.startDate)} – {formatDate(plan.endDate)}.
      </p>
    </div>
  );
}

function AspirationBanner({ map }: { map: StrategyMap }) {
  const statement = map.plan.aspiration ?? map.plan.vision;
  // Without an aspiration the vision is shown, under its own name.
  const heading =
    !map.plan.aspiration && map.plan.vision ? 'Vision' : 'Strategic aspiration';
  const totals = [
    ...map.levels.map((level) => ({
      value: level.elementCount,
      label: level.elementCount === 1 ? level.label : level.pluralLabel,
    })),
    { value: map.totals.kpis, label: map.totals.kpis === 1 ? 'KPI' : 'KPIs' },
    {
      value: map.totals.activeInitiatives,
      label: map.totals.activeInitiatives === 1 ? 'Initiative' : 'Initiatives',
    },
  ];
  return (
    <section
      aria-label={heading}
      className="relative overflow-hidden rounded-card bg-sidebar px-6 py-6 text-sidebar-text shadow-card lg:px-8"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-16 size-80 rounded-full bg-gold/20 blur-3xl"
      />
      <p className="relative text-[0.6875rem] font-semibold tracking-[0.14em] text-gold uppercase">
        {heading}
      </p>
      <p className="relative mt-2 max-w-3xl text-xl leading-snug font-medium text-white">
        {statement ?? 'No aspiration recorded yet.'}
      </p>
      <dl className="relative mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-white/10 pt-4 sm:grid-cols-4">
        {totals.map((t) => (
          <div key={t.label} className="flex flex-col-reverse">
            <dt className="text-xs text-sidebar-muted">{t.label}</dt>
            <dd className="tabular text-3xl font-semibold tracking-tight text-white">
              {t.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Top-level cards (e.g. pillars), each holding its children (e.g. objectives). */
function StrategyTree({
  map,
  selectedId,
  canEdit,
  onAdd,
}: {
  map: StrategyMap;
  selectedId: string | undefined;
  canEdit: boolean;
  /** Add an element: null = a new top-level one, an id = under it. */
  onAdd: (parentId: string | null) => void;
}) {
  const childrenOf = useMemo(() => {
    const result = new Map<string | null, MapElement[]>();
    for (const element of map.elements) {
      const list = result.get(element.parentId) ?? [];
      list.push(element);
      result.set(element.parentId, list);
    }
    for (const list of result.values())
      list.sort((a, b) => a.sortOrder - b.sortOrder);
    return result;
  }, [map.elements]);

  const roots = childrenOf.get(null) ?? [];
  const top = map.levels[0];
  const second = map.levels[1];
  const topLabel = top?.label ?? 'Pillar';

  const addTop = canEdit && (
    <li>
      <AddTile onClick={() => onAdd(null)} className="h-full min-h-40">
        Add {topLabel.toLowerCase()}
      </AddTile>
    </li>
  );

  if (roots.length === 0) {
    return (
      <Card>
        <EmptyState
          title={`No ${top?.pluralLabel.toLowerCase() ?? 'elements'} yet`}
          description="Add the first one to start building the strategy map."
          action={
            canEdit ? (
              <Button onClick={() => onAdd(null)}>
                <Plus aria-hidden="true" />
                Add {topLabel.toLowerCase()}
              </Button>
            ) : undefined
          }
        />
      </Card>
    );
  }

  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {roots.map((root, index) => {
        const children = childrenOf.get(root.id) ?? [];
        const selected = root.id === selectedId;
        return (
          <li
            key={root.id}
            className={cn(
              'flex flex-col rounded-card border border-t-4 border-t-gold bg-surface p-4 shadow-card',
              selected ? 'border-primary ring-1 ring-primary' : 'border-border',
            )}
          >
            <ElementLink element={root} className="group block">
              <span className="block font-mono text-xs font-medium text-impact-text uppercase">
                {topLabel} {String(index + 1).padStart(2, '0')}
              </span>
              <h2 className="mt-1 font-semibold text-ink group-hover:underline">
                {root.title}
              </h2>
              <span className="mt-0.5 block text-xs text-ink-muted">
                Sponsor:{' '}
                {root.sponsor?.jobTitle ?? root.sponsor?.name ?? 'Not assigned'}
              </span>
            </ElementLink>
            <div className="mt-3 flex items-center gap-3">
              <Meter
                value={root.executionScore}
                label={`Execution, ${root.title}`}
                className="flex-1"
              />
              <span className="tabular w-10 text-right text-sm font-medium">
                {formatPercent(root.executionScore)}
              </span>
            </div>
            {children.length > 0 && (
              <ul className="mt-4 flex flex-col gap-3">
                {children.map((child) => (
                  <li key={child.id}>
                    <ChildCard
                      element={child}
                      selected={child.id === selectedId}
                      grandchildren={childrenOf.get(child.id)?.length ?? 0}
                      nextLabel={
                        map.levels[
                          map.levels.findIndex((l) => l.id === child.levelId) +
                            1
                        ]?.pluralLabel
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
            {canEdit && second && (
              <AddTile
                onClick={() => onAdd(root.id)}
                className="mt-3"
                label={`Add ${second.label.toLowerCase()} to ${root.title}`}
              >
                Add {second.label.toLowerCase()}
              </AddTile>
            )}
          </li>
        );
      })}
      {addTop}
    </ul>
  );
}

/** A dashed "+ Add …" button, placed where the new item will appear. */
function AddTile({
  onClick,
  className,
  label,
  children,
}: {
  onClick: () => void;
  className?: string;
  /** Accessible name, when the visible text needs context. */
  label?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        'flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-border-strong px-3 py-2 text-sm font-medium text-ink-muted transition-colors hover:border-primary hover:bg-primary-soft hover:text-primary',
        className,
      )}
    >
      <Plus aria-hidden="true" className="size-4" />
      {children}
    </button>
  );
}

function ChildCard({
  element,
  selected,
  grandchildren,
  nextLabel,
}: {
  element: MapElement;
  selected: boolean;
  grandchildren: number;
  nextLabel: string | undefined;
}) {
  const kpi = element.headlineKpi;
  return (
    <ElementLink
      element={element}
      className={cn(
        'block rounded-md border p-3 transition-colors',
        selected
          ? 'border-primary bg-primary-soft ring-1 ring-primary'
          : 'border-border hover:border-border-strong',
      )}
    >
      <span className="block font-mono text-xs text-ink-muted">
        {element.code}
      </span>
      <span className="mt-1 block text-sm font-medium text-ink">
        {element.title}
      </span>
      {kpi && (
        <span className="mt-1 block text-xs text-ink-muted">
          {kpi.name}: {formatKpiValue(kpi.baseline, kpi.unit)} →{' '}
          {formatKpiValue(kpi.target, kpi.unit)}
        </span>
      )}
      <span className="mt-1.5 flex items-center gap-1.5 text-xs text-ink-muted">
        <span
          aria-hidden="true"
          className={cn('size-1.5 rounded-full', HEALTH_DOT[element.health])}
        />
        {plural(element.initiatives.total, 'initiative')} ·{' '}
        {OBJECTIVE_HEALTH_WORDS[element.health]}
        {grandchildren > 0 &&
          nextLabel &&
          ` · ${grandchildren} ${nextLabel.toLowerCase()}`}
      </span>
    </ElementLink>
  );
}

/**
 * Selecting an element is a link: it can be opened in a new tab or shared.
 * The router marks the selected one with aria-current (its URL is the page's).
 */
function ElementLink({
  element,
  className,
  children,
}: {
  element: MapElement;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link
      to="/strategy"
      search={{ element: element.id }}
      resetScroll={false}
      className={className}
    >
      {children}
    </Link>
  );
}

function MapSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <output className="sr-only">Loading the strategy map…</output>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-80" />
        <Skeleton className="h-8 w-96 max-w-full" />
      </div>
      <Skeleton className="h-24" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-72" />
        ))}
      </div>
    </div>
  );
}
