import { OBJECTIVE_AUTHOR_ROLES, STRATEGY_EDITOR_ROLES } from '@sims/contracts';
import { useSession } from '@/auth/use-auth';
import { Alert } from '@/components/ui/alert';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { request } from '@/lib/api/client';
import { hasAnyRole } from '@/lib/access';
import { BoxList } from './box-list';
import type { SaveTracker } from './save-tracker';
import { ownerNote, type PlanItems } from './use-plan-items';

/**
 * The objectives under each pillar. Pillars are the Board's; any head of
 * unit adds objectives under any of them and owns what they add.
 */
export function ObjectivesPanel({
  planId,
  items,
  tracker,
}: {
  planId: string;
  items: PlanItems;
  tracker: SaveTracker;
}) {
  const session = useSession();
  const editor = hasAnyRole(session, STRATEGY_EDITOR_ROLES);
  const author = hasAnyRole(session, OBJECTIVE_AUTHOR_ROLES);
  const me = session.membership.id;
  const [top, level] = items.levels;
  const pillarWord = (top?.label ?? 'pillar').toLowerCase();

  if (!level) {
    return (
      <Alert tone="info">
        Your framework has a single level, so there is nothing to add under it.
      </Alert>
    );
  }
  if (items.pillars.length === 0) {
    return (
      <Alert tone="info">
        There are no {(top?.pluralLabel ?? 'pillars').toLowerCase()} yet. The
        Strategy Office adds them in set-up; objectives go under them.
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader
          title={`${level.pluralLabel} under each ${pillarWord}`}
          description={
            author
              ? `What your unit will achieve to strengthen each ${pillarWord}. Any head of unit can add them under any ${pillarWord}: you own the ones you add, and can rename or remove them. Each box saves when you leave it or press Enter.`
              : `What each ${pillarWord} will achieve. Heads of unit add these; ask yours to add one.`
          }
        />
      </Card>
      {items.pillars.map((pillar, index) => (
        <Card key={pillar.id} aria-labelledby={`pillar-${pillar.id}`}>
          <CardBody className="flex flex-col gap-3">
            <div>
              <p className="font-mono text-xs text-ink-muted uppercase">
                {top?.label ?? 'Pillar'} {index + 1} · {pillar.code}
              </p>
              <h2
                id={`pillar-${pillar.id}`}
                className="text-lg font-semibold text-ink"
              >
                {pillar.title}
              </h2>
            </div>
            <BoxList
              label={`${pillar.title}: ${level.label}`}
              items={items.childrenOf(pillar.id).map((o) => ({
                id: o.id,
                code: o.code,
                title: o.title,
                editable: editor || o.owner?.membershipId === me,
                note: ownerNote(o.owner, me),
              }))}
              minBoxes={1}
              canAdd={author}
              placeholder={`What will your unit achieve for ${pillar.title}?`}
              tracker={tracker}
              create={(title) =>
                request('createElement', {
                  params: { id: planId },
                  body: { title, parentId: pillar.id },
                })
              }
              rename={(id, title) =>
                request('updateElement', { params: { id }, body: { title } })
              }
              remove={(id) => request('deleteElement', { params: { id } })}
            />
          </CardBody>
        </Card>
      ))}
    </div>
  );
}
