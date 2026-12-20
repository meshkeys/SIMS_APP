import {
  type MapElement,
  PROPOSER_ROLES,
  STRATEGY_EDITOR_ROLES,
} from '@sims/contracts';
import { useSession } from '@/auth/use-auth';
import { Alert } from '@/components/ui/alert';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { request } from '@/lib/api/client';
import { hasAnyRole } from '@/lib/access';
import { useApiQuery } from '@/lib/api/query';
import { inviteeNote } from '@/lib/assignee';
import { STATUS_LABELS } from '../initiative/labels';
import { ReviewBadge } from '../initiative/review-badge';
import { CustomFieldsCard } from '../setup/custom-fields-card';
import { BoxList } from './box-list';
import type { SaveTracker } from './save-tracker';
import { ownerNote, type PlanItems } from './use-plan-items';

/**
 * The work that delivers each objective, under its pillar. New ones start
 * as drafts owned by whoever added them.
 */
export function InitiativesPanel({
  planId,
  word,
  items,
  tracker,
}: {
  planId: string;
  /** The organisation's word for an initiative. */
  word: string;
  items: PlanItems;
  tracker: SaveTracker;
}) {
  const session = useSession();
  const editor = hasAnyRole(session, STRATEGY_EDITOR_ROLES);
  const proposer = hasAnyRole(session, PROPOSER_ROLES);
  const me = session.membership.id;
  const [top, second] = items.levels;
  const targetWord = ((second ?? top)?.label ?? 'objective').toLowerCase();
  // Initiatives deliver the lowest level: objectives, or pillars alone.
  const targetsOf = (pillar: MapElement) =>
    second ? items.childrenOf(pillar.id) : [pillar];

  const anyTarget = items.pillars.some((p) => targetsOf(p).length > 0);
  if (!anyTarget) {
    return (
      <Alert tone="info">
        Add {((second ?? top)?.pluralLabel ?? 'objectives').toLowerCase()}{' '}
        first: each {word.toLowerCase()} delivers one.
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader
          title={`${word}s that deliver each ${targetWord}`}
          description={
            proposer
              ? `The projects and programmes that make each ${targetWord} happen, e.g. "Launch mobile banking app". What you add starts as a draft that you own: you can rename or remove it until it starts. There is no approval step: it shows "To be reviewed" until the Strategy Office reviews it, and work goes ahead meanwhile. Open it from the ${word.toLowerCase()}s list to add dates, budget and a sponsor.`
              : `The projects and programmes that make each ${targetWord} happen.`
          }
        />
      </Card>
      {items.pillars.map((pillar) => {
        const targets = targetsOf(pillar);
        if (targets.length === 0) return null;
        return (
          <Card key={pillar.id} aria-labelledby={`pillar-${pillar.id}`}>
            <CardBody className="flex flex-col gap-5">
              <h2
                id={`pillar-${pillar.id}`}
                className="text-sm font-medium text-ink-muted"
              >
                {top?.label ?? 'Pillar'} {pillar.code} · {pillar.title}
              </h2>
              {targets.map((target) => (
                <section
                  key={target.id}
                  aria-labelledby={`target-${target.id}`}
                  className="flex flex-col gap-2"
                >
                  <h3
                    id={`target-${target.id}`}
                    className="font-semibold text-ink"
                  >
                    <span className="mr-2 font-mono text-xs text-ink-muted">
                      {target.code}
                    </span>
                    {target.title}
                  </h3>
                  <BoxList
                    label={`${target.title}: ${word}`}
                    items={items.initiativesFor(target.id).map((i) => {
                      const mine = i.owner?.membershipId === me;
                      const draft = i.status === 'DRAFT';
                      return {
                        id: i.id,
                        code: i.code,
                        title: i.title,
                        editable: editor || (mine && draft),
                        removable: draft,
                        note: [
                          STATUS_LABELS[i.status],
                          i.ownerInvitee
                            ? `Owner: ${inviteeNote(i.ownerInvitee)}`
                            : ownerNote(i.owner, me),
                        ]
                          .filter(Boolean)
                          .join(' · '),
                        badge: <ReviewBadge review={i.review} />,
                      };
                    })}
                    minBoxes={1}
                    minLength={3}
                    canAdd={proposer}
                    placeholder="What work will deliver this?"
                    tracker={tracker}
                    create={(title) =>
                      request('createInitiative', {
                        body: {
                          title,
                          status: 'DRAFT',
                          planId,
                          objectives: [
                            {
                              elementId: target.id,
                              weight: 100,
                              isPrimary: true,
                            },
                          ],
                        },
                      })
                    }
                    rename={(id, title) =>
                      request('updateInitiative', {
                        params: { id },
                        body: { title },
                      })
                    }
                    remove={(id) =>
                      request('deleteInitiative', { params: { id } })
                    }
                  />
                </section>
              ))}
            </CardBody>
          </Card>
        );
      })}
      {editor && <ExtraFields word={word} />}
    </div>
  );
}

/** The Strategy Office's own fields on every initiative (e.g. "Budget code"). */
function ExtraFields({ word }: { word: string }) {
  const state = useApiQuery('getOnboarding', {});
  if (!state.data) return null;
  return (
    <details className="rounded-card border border-dashed border-border-strong bg-surface p-4">
      <summary className="cursor-pointer text-sm font-medium text-ink">
        Optional: extra fields for your {word.toLowerCase()}s
      </summary>
      <div className="mt-3">
        <CustomFieldsCard fields={state.data.customFields} />
      </div>
    </details>
  );
}
