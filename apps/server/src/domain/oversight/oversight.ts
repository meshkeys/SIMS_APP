/**
 * Oversight (ADR-042): fixed checks over a plan that say what is missing,
 * overdue or off track, who should act on each, and who has the most to do.
 *
 * Pure: the service loads a snapshot of the plan; this decides.
 */
import {
  type EarlyWarning,
  type Health,
  type InitiativeStatus,
  OVERSIGHT_CHECKS,
  OVERSIGHT_ITEM_LIMIT,
  type Oversight,
  type OversightCheckKey,
  type OversightGroup,
  type OversightItem,
  type OversightPerson,
} from '@sims/contracts';

export interface SnapshotPerson extends OversightPerson {
  /** Membership id, or invitation id for someone invited. */
  id: string;
  /** Invitations only: the link has expired. */
  expired?: boolean;
}

export interface OversightSnapshot {
  /** Today, as "2026-12-20". */
  today: string;
  /** Every element of the plan; depth 1 = pillars, 2 = objectives. */
  elements: {
    id: string;
    code: string;
    title: string;
    parentId: string | null;
    depth: number;
    owner: SnapshotPerson | null;
    health: Health;
  }[];
  initiatives: {
    id: string;
    code: string;
    title: string;
    status: InitiativeStatus;
    /** False for sensitive work the viewer may not see: counted, never listed. */
    visible: boolean;
    reviewed: boolean;
    health: Health;
    /** The primary objective (or any element) it delivers. */
    primaryElementId: string | null;
    /** Every element it is linked to. */
    elementIds: string[];
    owner: SnapshotPerson | null;
    sponsor: SnapshotPerson | null;
    /** Forecast end, else baseline end. */
    end: string | null;
    /** Signs of slipping, most serious first (slice 51e); empty when none or not worked out. */
    warnings?: EarlyWarning[];
    milestones: {
      id: string;
      title: string;
      /** Forecast date, else baseline date. */
      due: string;
      open: boolean;
    }[];
    tasks: {
      id: string;
      title: string;
      done: boolean;
      dueDate: string | null;
      assignee: SnapshotPerson | null;
    }[];
  }[];
}

const OPEN: readonly InitiativeStatus[] = [
  'DRAFT',
  'PROPOSED',
  'APPROVED',
  'ACTIVE',
  'ON_HOLD',
];
const HEALTH_WORDS: Partial<Record<Health, string>> = {
  RED: 'Delayed',
  AMBER: 'At risk',
};

const daysBetween = (from: string, to: string) =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  );
export const overdueWords = (days: number) =>
  `${days} ${days === 1 ? 'day' : 'days'} overdue`;

interface Finding {
  item: OversightItem;
  /** Higher comes first. */
  weight: number;
}

/** One thing found, with the id of the person who should act. */
export interface OversightFinding {
  key: OversightCheckKey;
  group: OversightGroup;
  item: OversightItem;
  /** Membership or invitation id; null when it is the Strategy Office's. */
  responsibleId: string | null;
  /** Higher comes first within a check. */
  weight: number;
}

/** Runs every check; `pillarId` keeps only what is under that pillar. */
export function oversee(
  snapshot: OversightSnapshot,
  pillarId?: string,
): Pick<Oversight, 'counts' | 'checks' | 'people'> {
  return summarise(findOversight(snapshot, pillarId));
}

/** Every finding, check by check, worst first within each. */
export function findOversight(
  snapshot: OversightSnapshot,
  pillarId?: string,
): OversightFinding[] {
  const byId = new Map(snapshot.elements.map((e) => [e.id, e]));
  const pillarOf = (elementId: string | null) => {
    let node = elementId ? byId.get(elementId) : undefined;
    while (node?.parentId) node = byId.get(node.parentId);
    return node ?? null;
  };
  const inScope = (elementId: string | null) =>
    !pillarId || pillarOf(elementId)?.id === pillarId;
  const pillarRef = (elementId: string | null) => {
    const pillar = pillarOf(elementId);
    return pillar ? { code: pillar.code, title: pillar.title } : null;
  };

  const findings = Object.fromEntries(
    Object.keys(OVERSIGHT_CHECKS).map((key) => [key, [] as Finding[]]),
  ) as Record<OversightCheckKey, Finding[]>;
  const add = (key: OversightCheckKey, item: OversightItem, weight = 0) =>
    findings[key].push({ item, weight });

  // ------------------------------------------------ pillars and objectives
  // An objective "has initiatives" when any not-cancelled initiative is
  // linked to it or below it, sensitive or not.
  const delivered = new Set<string>();
  for (const initiative of snapshot.initiatives) {
    if (initiative.status === 'CANCELLED') continue;
    for (const elementId of initiative.elementIds) {
      let node = byId.get(elementId);
      while (node) {
        delivered.add(node.id);
        node = node.parentId ? byId.get(node.parentId) : undefined;
      }
    }
  }
  const elementItem = (
    e: OversightSnapshot['elements'][number],
    responsible: OversightPerson | null,
    detail: string | null,
  ): OversightItem => ({
    kind: e.depth === 1 ? 'PILLAR' : 'OBJECTIVE',
    id: e.id,
    elementId: e.id,
    initiativeId: null,
    code: e.code,
    title: e.title,
    context: null,
    pillar: e.depth === 1 ? null : pillarRef(e.id),
    responsible,
    detail,
    dueDate: null,
  });
  // Items carry name and invited only; the id groups the follow-up list.
  const idOf = new WeakMap<OversightPerson, string>();
  const person = (p: SnapshotPerson | null): OversightPerson | null => {
    if (!p) return null;
    const shown = { name: p.name, invited: p.invited };
    idOf.set(shown, p.id);
    return shown;
  };

  for (const e of snapshot.elements) {
    if (!inScope(e.id)) continue;
    if (e.depth === 1) {
      if (!snapshot.elements.some((c) => c.parentId === e.id))
        add('PILLAR_NO_OBJECTIVES', elementItem(e, null, null));
    } else if (e.depth === 2) {
      if (!e.owner) add('OBJECTIVE_NO_OWNER', elementItem(e, null, null));
      if (!delivered.has(e.id))
        add('OBJECTIVE_NO_INITIATIVES', elementItem(e, person(e.owner), null));
    }
    const words = HEALTH_WORDS[e.health];
    if (words && e.depth <= 2)
      add(
        'ELEMENT_OFF_TRACK',
        elementItem(e, person(e.owner), words),
        e.health === 'RED' ? 1 : 0,
      );
  }

  // ------------------------------------------- initiatives and their work
  for (const i of snapshot.initiatives) {
    if (!i.visible || !OPEN.includes(i.status)) continue;
    if (!inScope(i.primaryElementId)) continue;
    const objectiveOwner = i.primaryElementId
      ? (byId.get(i.primaryElementId)?.owner ?? null)
      : null;
    // Who to chase: the owner (or owner-to-be), else the sponsor, else
    // whoever owns the objective it delivers.
    const accountable = i.owner ?? i.sponsor ?? objectiveOwner;
    const base = {
      initiativeId: i.id,
      elementId: null,
      code: i.code,
      pillar: pillarRef(i.primaryElementId),
      dueDate: null,
    };
    const initiativeItem = (
      detail: string | null,
      responsible = accountable,
      dueDate: string | null = null,
    ): OversightItem => ({
      ...base,
      kind: 'INITIATIVE',
      id: i.id,
      title: i.title,
      context: null,
      responsible: person(responsible),
      detail,
      dueDate,
    });

    if (!i.owner) add('INITIATIVE_NO_OWNER', initiativeItem(null));
    if (!i.end) add('INITIATIVE_NO_END_DATE', initiativeItem(null));
    if (i.milestones.length === 0 && i.tasks.length === 0)
      add('INITIATIVE_NOTHING_PLANNED', initiativeItem(null));
    if (!i.reviewed) add('TO_BE_REVIEWED', initiativeItem(null));
    if (i.owner?.invited)
      add(
        'WAITING_FOR_INVITEE',
        initiativeItem(
          i.owner.expired
            ? 'Owner-to-be · invitation expired'
            : 'Owner-to-be · not joined yet',
          i.owner,
        ),
        i.owner.expired ? 1 : 0,
      );
    if (i.end && i.end < snapshot.today && i.status !== 'ON_HOLD') {
      const days = daysBetween(i.end, snapshot.today);
      add(
        'INITIATIVE_PAST_END',
        initiativeItem(
          `${days} ${days === 1 ? 'day' : 'days'} past its end date`,
          accountable,
          i.end,
        ),
        days,
      );
    }
    const [warning, ...moreWarnings] = i.warnings ?? [];
    if (warning)
      add(
        'INITIATIVE_SLIPPING',
        initiativeItem(
          moreWarnings.length > 0
            ? `${warning.detail} · ${moreWarnings.length} more ${moreWarnings.length === 1 ? 'sign' : 'signs'}`
            : warning.detail,
          accountable,
          warning.kind === 'HEADING_FOR_RED' ? warning.date : null,
        ),
        // Heading for Red first, then the most signs.
        (warning.kind === 'HEADING_FOR_RED' ? 10 : 0) + moreWarnings.length,
      );
    if (i.status === 'ACTIVE' && (i.health === 'RED' || i.health === 'AMBER'))
      add(
        i.health === 'RED' ? 'INITIATIVE_DELAYED' : 'INITIATIVE_AT_RISK',
        initiativeItem(HEALTH_WORDS[i.health]!),
      );

    for (const m of i.milestones) {
      if (!m.open || m.due >= snapshot.today) continue;
      const days = daysBetween(m.due, snapshot.today);
      add(
        'MILESTONE_OVERDUE',
        {
          ...base,
          kind: 'MILESTONE',
          id: m.id,
          title: m.title,
          context: i.title,
          responsible: person(accountable),
          detail: overdueWords(days),
          dueDate: m.due,
        },
        days,
      );
    }
    for (const t of i.tasks) {
      if (t.done) continue;
      const taskItem = (
        detail: string | null,
        responsible: SnapshotPerson | null,
        dueDate: string | null = null,
      ): OversightItem => ({
        ...base,
        kind: 'TASK',
        id: t.id,
        title: t.title,
        context: i.title,
        responsible: person(responsible),
        detail,
        dueDate,
      });
      if (!t.assignee) add('TASK_NO_OWNER', taskItem(null, accountable));
      if (!t.dueDate)
        add('TASK_NO_DUE_DATE', taskItem(null, t.assignee ?? accountable));
      if (t.assignee?.invited)
        add(
          'WAITING_FOR_INVITEE',
          taskItem(
            t.assignee.expired
              ? 'Task · invitation expired'
              : 'Task · not joined yet',
            t.assignee,
          ),
          t.assignee.expired ? 1 : 0,
        );
      if (t.dueDate && t.dueDate < snapshot.today) {
        const days = daysBetween(t.dueDate, snapshot.today);
        add(
          'TASK_OVERDUE',
          taskItem(overdueWords(days), t.assignee ?? accountable, t.dueDate),
          days,
        );
      }
    }
  }

  return (Object.keys(OVERSIGHT_CHECKS) as OversightCheckKey[]).flatMap((key) =>
    findings[key]
      .map((f, index) => ({ ...f, index }))
      .sort((a, b) => b.weight - a.weight || a.index - b.index)
      .map(({ item, weight }) => ({
        key,
        group: OVERSIGHT_CHECKS[key],
        item,
        weight,
        responsibleId: item.responsible
          ? (idOf.get(item.responsible) ?? null)
          : null,
      })),
  );
}

/** Totals, capped lists per check, and the people with the most to act on. */
export function summarise(
  findings: OversightFinding[],
): Pick<Oversight, 'counts' | 'checks' | 'people'> {
  const checks = (Object.keys(OVERSIGHT_CHECKS) as OversightCheckKey[]).map(
    (key) => {
      const mine = findings.filter((f) => f.key === key);
      return {
        key,
        group: OVERSIGHT_CHECKS[key],
        total: mine.length,
        items: mine.slice(0, OVERSIGHT_ITEM_LIMIT).map((f) => f.item),
      };
    },
  );
  const counts = { MISSING: 0, OVERDUE: 0, OFF_TRACK: 0 };
  const people = new Map<
    string,
    OversightPerson & { missing: number; overdue: number; offTrack: number }
  >();
  for (const check of checks) counts[check.group] += check.total;
  for (const { item, group, responsibleId } of findings) {
    if (!item.responsible) continue;
    const key = responsibleId ?? item.responsible.name;
    const entry = people.get(key) ?? {
      ...item.responsible,
      missing: 0,
      overdue: 0,
      offTrack: 0,
    };
    if (group === 'MISSING') entry.missing++;
    else if (group === 'OVERDUE') entry.overdue++;
    else entry.offTrack++;
    people.set(key, entry);
  }
  const load = (p: { missing: number; overdue: number; offTrack: number }) =>
    p.missing + p.overdue + p.offTrack;
  return {
    counts,
    checks,
    people: [...people.values()]
      .sort(
        (a, b) =>
          b.overdue - a.overdue ||
          load(b) - load(a) ||
          a.name.localeCompare(b.name),
      )
      .slice(0, 10),
  };
}
