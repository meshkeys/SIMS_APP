import { STRATEGY_EDITOR_ROLES, type StrategyMap } from '@sims/contracts';
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { FileSpreadsheet, Network } from 'lucide-react';
import { Tabs } from 'radix-ui';
import { ThreadsPanel } from '@/features/questions/threads-panel';
import { useSession } from '@/auth/use-auth';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { formatDate } from '@/lib/format';
import { PlanDatesButton } from './plan-dates';
import { hasAnyRole } from '@/lib/access';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { useApiQuery } from '@/lib/api/query';
import { errorMessage } from '@/lib/api/errors';
import { InitiativesPanel } from './initiatives-panel';
import { PLAN_TABS, type PlanTab } from './plan-tabs';
import { ObjectivesPanel } from './objectives-panel';
import { useSaveTracker } from './save-tracker';
import { TasksPanel } from './tasks-panel';
import { usePlanItems } from './use-plan-items';

const route = getRouteApi('/app/plan');

/** The organisation's own word for an initiative, from the session. */
function initiativeWord(terminology: unknown): string {
  const word =
    terminology && typeof terminology === 'object'
      ? (terminology as Record<string, unknown>).initiative
      : undefined;
  return typeof word === 'string' && word.trim() ? word.trim() : 'Initiative';
}

/**
 * Where the plan is filled in, top-down under the Board's pillars: heads of
 * unit add objectives, the initiatives that deliver them, and the tasks,
 * each with an owner and a due date.
 */
export function PlanPage() {
  const map = useApiQuery('getCurrentStrategyMap', {});

  if (map.isPending) {
    return (
      <div className="flex flex-col gap-6">
        <output className="sr-only">Loading the plan…</output>
        <Skeleton className="h-24" />
        <Skeleton className="h-96" />
      </div>
    );
  }
  if (map.isError) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Plan" />
        <Card>
          {map.error.code === 'NO_PLAN' ? (
            <EmptyState
              title="No strategic plan yet"
              description="Once the Strategy Office sets out the vision and pillars, objectives, initiatives and tasks are added here."
            />
          ) : (
            <ErrorState error={map.error} onRetry={() => void map.refetch()} />
          )}
        </Card>
      </div>
    );
  }
  return <Plan map={map.data} />;
}

function Plan({ map }: { map: StrategyMap }) {
  const { tab = 'objectives' } = route.useSearch();
  const navigate = useNavigate();
  const session = useSession();
  const word = initiativeWord(session.organisation.terminology);
  const items = usePlanItems({ id: map.plan.id, levels: map.levels });
  const tracker = useSaveTracker();
  const [, second] = map.levels;
  const labels: Record<PlanTab, string> = {
    objectives: second?.pluralLabel ?? 'Objectives',
    initiatives: `${word}s`,
    tasks: 'Tasks',
    questions: 'Questions',
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`${map.plan.name} · ${formatDate(map.plan.startDate)} – ${formatDate(map.plan.endDate)}`}
        title="Plan"
        description="The pillars are set by the Strategy Office and shape the strategy map everyone works to. Heads of unit add the objectives under them, the work that delivers each one, and the tasks: who does what, by when."
        actions={
          <div className="flex items-center gap-2">
            {hasAnyRole(session, STRATEGY_EDITOR_ROLES) && (
              <PlanDatesButton plan={map.plan} />
            )}
            {hasAnyRole(session, STRATEGY_EDITOR_ROLES) && (
              <Button asChild variant="secondary">
                <Link to="/plan/bulk">
                  <FileSpreadsheet aria-hidden="true" />
                  Bulk set-up
                </Link>
              </Button>
            )}
            <Button asChild variant="secondary">
              <Link to="/strategy">
                <Network aria-hidden="true" />
                Strategy map
              </Link>
            </Button>
          </div>
        }
      />
      {map.plan.vision && (
        <Card className="border-l-4 border-l-gold px-5 py-4">
          <p className="text-xs font-semibold tracking-[0.14em] text-impact-text uppercase">
            Our vision
          </p>
          <p className="mt-1 text-ink">{map.plan.vision}</p>
        </Card>
      )}

      <Tabs.Root
        value={tab}
        onValueChange={(next) =>
          void navigate({
            to: '/plan',
            search: next === 'objectives' ? {} : { tab: next as PlanTab },
            replace: true,
            resetScroll: false,
          })
        }
      >
        <Tabs.List
          aria-label="Plan sections"
          className="flex gap-1 overflow-x-auto border-b border-border"
        >
          {PLAN_TABS.map((key) => (
            <Tabs.Trigger
              key={key}
              value={key}
              className="-mb-px border-b-2 border-transparent px-3 py-2.5 text-sm whitespace-nowrap text-ink-muted transition-colors hover:text-ink data-[state=active]:border-impact data-[state=active]:font-semibold data-[state=active]:text-ink"
            >
              {labels[key]}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <div className="pt-6">
          {items.loading ? (
            <>
              <output className="sr-only">Loading your plan…</output>
              <Skeleton className="h-96" />
            </>
          ) : items.error ? (
            <Alert tone="danger">
              The plan could not be loaded: {errorMessage(items.error)}
            </Alert>
          ) : (
            <>
              <Tabs.Content value="objectives">
                <ObjectivesPanel
                  planId={map.plan.id}
                  items={items}
                  tracker={tracker}
                />
              </Tabs.Content>
              <Tabs.Content value="initiatives">
                <InitiativesPanel
                  planId={map.plan.id}
                  word={word}
                  items={items}
                  tracker={tracker}
                />
              </Tabs.Content>
              <Tabs.Content value="tasks">
                <TasksPanel
                  planEndDate={map.plan.endDate}
                  word={word}
                  items={items}
                  tracker={tracker}
                />
              </Tabs.Content>
              <Tabs.Content value="questions">
                <ThreadsPanel
                  subjectType="PLAN"
                  subjectId={map.plan.id}
                  description="Questions and comments on the plan as a whole. Ask about a pillar or objective on the strategy map, and about an initiative on its page."
                />
              </Tabs.Content>
            </>
          )}
        </div>
      </Tabs.Root>
    </div>
  );
}
