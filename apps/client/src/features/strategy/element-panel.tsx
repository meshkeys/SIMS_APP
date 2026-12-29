import type {
  ElementContributor,
  ElementDetail,
  KpiSummary,
  PipelineInitiative,
  StrategyMap,
} from '@sims/contracts';
import { Link } from '@tanstack/react-router';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge, HealthBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody } from '@/components/ui/card';
import { Meter } from '@/components/ui/meter';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { STATUS_LABELS } from '@/features/initiative/labels';
import {
  QuestionsButton,
  ThreadsPanel,
} from '@/features/questions/threads-panel';
import { useApiQuery } from '@/lib/api/query';
import { formatKpiValue, formatPercent, plural } from '@/lib/format';
import {
  DeleteDraftDialog,
  DeleteElementDialog,
  EditElementDialog,
} from './element-dialogs';
import { AcrossTheGroup, GroupObjectiveLine } from './group-objective';

/**
 * The selected element: its KPIs, the initiatives delivering it and, for a
 * pillar, every objective under it with their initiatives.
 */
export function ElementPanel({
  elementId,
  map,
  canEdit,
  onAddChild,
}: {
  elementId: string;
  map: StrategyMap;
  canEdit: boolean;
  /** Open "Add objective" (or the next level) under this element. */
  onAddChild: (parentId: string) => void;
}) {
  const element = useApiQuery('getElement', { params: { id: elementId } });
  const ref = useRef<HTMLDivElement>(null);
  // The panel sits below the map: bring it into view when something is picked.
  useEffect(() => {
    ref.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, []);

  return (
    <div ref={ref} className="scroll-mt-4">
      <Card
        aria-labelledby="element-title"
        aria-busy={element.isPending || undefined}
      >
        {element.isPending ? (
          <CardBody className="flex flex-col gap-3">
            <output className="sr-only">Loading…</output>
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-7 w-80 max-w-full" />
            <Skeleton className="h-40" />
          </CardBody>
        ) : element.isError ? (
          <ErrorState
            error={element.error}
            onRetry={() => void element.refetch()}
            title={
              element.error.status === 404
                ? 'This element no longer exists'
                : 'This element could not be loaded'
            }
          />
        ) : (
          <Detail
            element={element.data}
            map={map}
            canEdit={canEdit}
            onAddChild={onAddChild}
          />
        )}
      </Card>
      {element.isSuccess && (
        <div className="mt-5">
          <ThreadsPanel
            subjectType="ELEMENT"
            subjectId={elementId}
            description={`Questions and comments on this ${element.data.level.label.toLowerCase()} from the Board and management. They change nothing here; management answers questions and the asker closes them.`}
          />
        </div>
      )}
    </div>
  );
}

function Detail({
  element,
  map,
  canEdit,
  onAddChild,
}: {
  element: ElementDetail;
  map: StrategyMap;
  canEdit: boolean;
  onAddChild: (parentId: string) => void;
}) {
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null);
  const [deleting, setDeleting] = useState<PipelineInitiative | null>(null);
  const parents = element.breadcrumb.map((b) => b.title).join(' › ');
  const levelIndex = map.levels.findIndex((l) => l.id === element.level.id);
  const childLevel = map.levels[levelIndex + 1];
  const label = element.level.label.toLowerCase();
  const ownInitiatives =
    element.contributors.length +
    element.pipeline.length +
    element.hiddenContributors;

  const initiatives = (
    <InitiativeList
      contributors={element.contributors}
      pipeline={element.pipeline}
      hidden={element.hiddenContributors}
      objectiveId={element.id}
      canEdit={canEdit}
      onDelete={setDeleting}
    />
  );

  return (
    <CardBody>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-mono text-xs text-ink-muted">
            {element.code}
            {parents && ` · ${parents}`}
          </p>
          <h2
            id="element-title"
            className="mt-1 text-xl font-semibold text-ink"
          >
            {element.title}
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            {element.level.label} owner:{' '}
            {element.owner?.jobTitle ?? element.owner?.name ?? 'Not assigned'}
          </p>
          <GroupObjectiveLine element={element} />
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setDialog('edit')}
            >
              <Pencil aria-hidden="true" />
              Edit {label}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setDialog('delete')}
              className="text-danger"
            >
              <Trash2 aria-hidden="true" />
              Delete
            </Button>
          </div>
        )}
      </div>
      {element.description && (
        <p className="mt-3 max-w-3xl text-sm text-ink">{element.description}</p>
      )}

      <AcrossTheGroup element={element} />

      {childLevel && (
        <section aria-labelledby="children-title" className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 id="children-title" className="font-semibold text-ink">
              {childLevel.pluralLabel} under this {label}
            </h3>
            {canEdit && (
              <Button size="sm" onClick={() => onAddChild(element.id)}>
                <Plus aria-hidden="true" />
                Add {childLevel.label.toLowerCase()}
              </Button>
            )}
          </div>
          {element.children.length === 0 ? (
            <EmptyState
              className="py-6"
              title={`No ${childLevel.pluralLabel.toLowerCase()} yet`}
              description={`Add the ${childLevel.pluralLabel.toLowerCase()} this ${label} will achieve.`}
            />
          ) : (
            <ul className="mt-3 grid gap-3 lg:grid-cols-2">
              {element.children.map((child) => (
                <li
                  key={child.id}
                  className="rounded-md border border-border p-3"
                >
                  <Link
                    to="/strategy"
                    search={{ element: child.id }}
                    resetScroll={false}
                    className="group block"
                  >
                    <span className="font-mono text-xs text-ink-muted">
                      {child.code}
                    </span>
                    <span className="block font-medium text-ink group-hover:underline">
                      {child.title}
                    </span>
                  </Link>
                  <InitiativeList
                    contributors={child.contributors}
                    pipeline={child.pipeline}
                    hidden={child.hiddenContributors}
                    objectiveId={child.id}
                    canEdit={canEdit}
                    onDelete={setDeleting}
                    compact
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="kpis-title">
          <h3 id="kpis-title" className="font-semibold text-ink">
            {element.level.label} KPIs
          </h3>
          {element.kpis.length === 0 ? (
            <EmptyState
              className="py-6"
              title="No KPIs yet"
              description="KPIs measure whether this is creating the intended value."
            />
          ) : (
            <KpiTable kpis={element.kpis} />
          )}
        </section>

        {(!childLevel || ownInitiatives > 0) && (
          <section aria-labelledby="contributors-title">
            <h3 id="contributors-title" className="font-semibold text-ink">
              Initiatives delivering this {label}
            </h3>
            {initiatives}
            <p className="mt-3 text-xs text-ink-muted">
              An initiative can contribute to several objectives, each with a
              contribution weight. Amber “To be reviewed” marks those the
              Strategy Office has not reviewed yet; work goes ahead meanwhile.
            </p>
          </section>
        )}
      </div>

      {dialog === 'edit' && (
        <EditElementDialog element={element} onClose={() => setDialog(null)} />
      )}
      {dialog === 'delete' && (
        <DeleteElementDialog
          element={element}
          onClose={() => setDialog(null)}
        />
      )}
      {deleting && (
        <DeleteDraftDialog
          initiative={deleting}
          onClose={() => setDeleting(null)}
        />
      )}
    </CardBody>
  );
}

/** Not reviewed by the Strategy Office yet; the work goes ahead meanwhile. */
function ToReview() {
  return (
    <Badge tone="warning" dot>
      To be reviewed
    </Badge>
  );
}

/**
 * Delivering initiatives first, then drafts and proposals. Each opens its
 * own page (where it is edited); drafts can be deleted from here.
 */
function InitiativeList({
  contributors,
  pipeline,
  hidden,
  objectiveId,
  canEdit,
  onDelete,
  compact = false,
}: {
  contributors: ElementContributor[];
  pipeline: PipelineInitiative[];
  hidden: number;
  objectiveId: string;
  canEdit: boolean;
  onDelete: (initiative: PipelineInitiative) => void;
  compact?: boolean;
}) {
  const none = contributors.length + pipeline.length === 0;
  return (
    <div className={compact ? 'mt-2' : 'mt-3'}>
      {none ? (
        compact ? (
          <p className="text-xs text-ink-muted">No initiatives yet.</p>
        ) : (
          <EmptyState
            className="py-6"
            title="No initiatives yet"
            description="Add one to start delivering this."
          />
        )
      ) : (
        <ul className="flex flex-col gap-2">
          {contributors.map((c) => (
            <li
              key={c.initiativeId}
              className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2"
            >
              <div className="min-w-0">
                <InitiativeLink id={c.initiativeId} title={c.title} />
                <p className="text-xs text-ink-muted">
                  {c.code} ·{' '}
                  {c.isPrimary ? 'Primary contributor' : 'Contributor'} ·{' '}
                  {formatPercent(c.contributionWeight)}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                {c.toReview && <ToReview />}
                <HealthBadge health={c.health} />
              </div>
            </li>
          ))}
          {pipeline.map((p) => (
            <li
              key={p.initiativeId}
              className="flex items-center justify-between gap-3 rounded-md border border-dashed border-border px-3 py-2"
            >
              <div className="min-w-0">
                <InitiativeLink id={p.initiativeId} title={p.title} />
                <p className="text-xs text-ink-muted">{p.code}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {p.toReview && <ToReview />}
                <Badge tone="neutral">{STATUS_LABELS[p.status]}</Badge>
                {canEdit && p.status === 'DRAFT' && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-danger"
                    aria-label={`Delete draft ${p.title}`}
                    onClick={() => onDelete(p)}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {hidden > 0 && (
        <p className="mt-2 text-xs text-ink-muted">
          {plural(hidden, 'restricted initiative')} not shown.
        </p>
      )}
      <Button
        asChild
        variant={compact ? 'link' : 'secondary'}
        size="sm"
        className={compact ? 'mt-2 text-xs' : 'mt-3'}
      >
        <Link to="/initiatives/new" search={{ objective: objectiveId }}>
          <Plus aria-hidden="true" />
          Add initiative
        </Link>
      </Button>
    </div>
  );
}

function InitiativeLink({ id, title }: { id: string; title: string }) {
  return (
    <Link
      to="/initiatives/$id"
      params={{ id }}
      className="block truncate text-sm font-medium text-ink hover:underline"
    >
      {title}
    </Link>
  );
}

function KpiTable({ kpis }: { kpis: KpiSummary[] }) {
  return (
    <div className="mt-3 overflow-x-auto rounded-md border border-border">
      <table className="w-full text-sm">
        <thead className="bg-surface-muted text-left text-xs text-ink-muted">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">
              KPI
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Baseline
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Target
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Actual
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              To target
            </th>
            <th scope="col" className="w-10 px-1 py-2">
              <span className="sr-only">Questions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {kpis.map((kpi) => {
            const target = kpi.currentTarget;
            return (
              <tr key={kpi.id}>
                <th
                  scope="row"
                  className="px-3 py-2.5 text-left font-normal text-ink"
                >
                  {kpi.name}
                </th>
                <td className="tabular px-3 py-2.5">
                  {formatKpiValue(kpi.baseline, kpi.unit)}
                </td>
                <td className="tabular px-3 py-2.5">
                  {formatKpiValue(target?.value ?? kpi.planTarget, kpi.unit)}
                  {target && (
                    <span className="block text-xs text-ink-muted">
                      {target.label}
                    </span>
                  )}
                </td>
                <td className="tabular px-3 py-2.5 font-semibold">
                  {formatKpiValue(kpi.latestValue, kpi.unit)}
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex min-w-28 items-center gap-2">
                    <Meter
                      value={
                        kpi.progressToTarget === null
                          ? null
                          : Math.max(0, kpi.progressToTarget)
                      }
                      tone="impact"
                      label={`Progress to target, ${kpi.name}`}
                      className="flex-1"
                    />
                    <span className="tabular w-10 text-right text-xs">
                      {formatPercent(kpi.progressToTarget)}
                    </span>
                  </div>
                </td>
                <td className="px-1 py-1.5">
                  <QuestionsButton
                    subjectType="KPI"
                    subjectId={kpi.id}
                    name={kpi.name}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
