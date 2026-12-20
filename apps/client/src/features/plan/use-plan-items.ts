import type {
  InitiativeDetail,
  LevelView,
  MapElement,
  PersonRef,
} from '@sims/contracts';
import { useQueries } from '@tanstack/react-query';
import { request } from '@/lib/api/client';
import { apiKey, useApiQuery } from '@/lib/api/query';

/** What the item lists need of a plan: set-up's plan and the map's both fit. */
export interface Plan {
  id: string;
  levels: Pick<LevelView, 'id' | 'label' | 'pluralLabel'>[];
}

/**
 * Everything already in the plan, for the item lists: its elements (in
 * display order) and its initiatives in full (with milestones and tasks).
 * Drafts and proposals are in the pipeline tab; after go-live, the rest too.
 */
export function usePlanItems(plan: Plan | null) {
  const planId = plan?.id ?? '';
  const enabled = Boolean(plan);
  const map = useApiQuery(
    'getStrategyMap',
    { params: { id: planId } },
    { enabled },
  );
  const tabs = ['pipeline', 'active'] as const;
  const registers = useQueries({
    queries: tabs.map((tab) => {
      const input = {
        query: { tab, planId, pageSize: 100, sort: 'code' as const },
      };
      return {
        queryKey: apiKey('listInitiatives', input),
        queryFn: () => request('listInitiatives', input),
        enabled,
      };
    }),
  });
  const ids = registers.flatMap((r) => r.data?.items.map((i) => i.id) ?? []);
  const details = useQueries({
    queries: ids.map((id) => ({
      queryKey: apiKey('getInitiative', { params: { id } }),
      queryFn: () => request('getInitiative', { params: { id } }),
    })),
  });

  const elements = map.data?.elements ?? [];
  const levels = plan?.levels ?? [];
  const at = (depthIndex: number): MapElement[] => {
    const levelId = levels[depthIndex]?.id;
    return elements
      .filter((e) => e.levelId === levelId)
      .sort(
        (a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code),
      );
  };
  const initiatives = details
    .map((d) => d.data)
    .filter((d): d is InitiativeDetail => d !== undefined)
    .sort((a, b) => a.code.localeCompare(b.code));

  return {
    levels,
    loading:
      enabled &&
      (map.isPending ||
        registers.some((r) => r.isPending) ||
        details.some((d) => d.isPending)),
    error:
      map.error ??
      registers.find((r) => r.error)?.error ??
      details.find((d) => d.error)?.error ??
      null,
    pillars: at(0),
    objectives: at(1),
    childrenOf: (parentId: string) =>
      elements
        .filter((e) => e.parentId === parentId)
        .sort(
          (a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code),
        ),
    initiatives,
    /** Initiatives whose home (primary) element is this one. */
    initiativesFor: (elementId: string) =>
      initiatives.filter((i) =>
        i.contributesTo.some((c) => c.isPrimary && c.elementId === elementId),
      ),
  };
}

export type PlanItems = ReturnType<typeof usePlanItems>;

/** Who owns an item, as the line under its box says it. */
export function ownerNote(
  owner: PersonRef | null,
  me: string,
): string | undefined {
  if (!owner) return undefined;
  return owner.membershipId === me ? 'Yours' : `Owner: ${owner.name}`;
}
