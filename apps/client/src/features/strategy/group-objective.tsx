import type { ElementDetail, GroupObjectives } from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Network } from 'lucide-react';
import { useState } from 'react';
import { HealthBadge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select } from '@/components/ui/form';
import { EmptyState, Skeleton } from '@/components/ui/states';
import { errorMessage } from '@/lib/api/errors';
import { useApiMutation, useApiQuery } from '@/lib/api/query';
import { formatPercent } from '@/lib/format';

/**
 * In a subsidiary: the group objective this element contributes to, and for
 * its Strategy Office a way to link or unlink it (slice 56c). Linking is
 * optional; nothing is shown in a company with no group.
 */
export function GroupObjectiveLine({ element }: { element: ElementDetail }) {
  const [open, setOpen] = useState(false);
  const linked = element.groupObjective;
  if (!linked && !element.canLinkGroupObjective) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
      <Network aria-hidden="true" className="size-4 text-ink-muted" />
      {linked ? (
        <span className="text-ink">
          Contributes to the group’s{' '}
          <span className="font-mono text-xs">{linked.code}</span>{' '}
          <span className="font-medium">{linked.title}</span>{' '}
          <span className="text-ink-muted">({linked.companyName})</span>
        </span>
      ) : (
        <span className="text-ink-muted">Not linked to a group objective</span>
      )}
      {element.canLinkGroupObjective && (
        <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
          {linked ? 'Change' : 'Link to the group…'}
        </Button>
      )}
      {open && <LinkDialog element={element} onClose={() => setOpen(false)} />}
    </div>
  );
}

function LinkDialog({
  element,
  onClose,
}: {
  element: ElementDetail;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const options = useApiQuery('getGroupObjectives', {});
  const [choice, setChoice] = useState(element.groupObjective?.id ?? '');
  const save = useApiMutation('linkGroupObjective', {
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      onClose();
    },
  });
  const company = options.data?.company?.name ?? 'the group';
  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title="Link to a group objective"
      description={`Which of ${company}’s objectives does ${element.code} ${element.title} help achieve? Linking is optional; the group then sees how this is doing.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            disabled={!options.data}
            onClick={() =>
              save.mutate({
                params: { id: element.id },
                body: { groupElementId: choice || null },
              })
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {save.error && <Alert tone="danger">{errorMessage(save.error)}</Alert>}
        {options.isPending ? (
          <Skeleton className="h-10" />
        ) : options.isError ? (
          <Alert tone="danger">{errorMessage(options.error)}</Alert>
        ) : (
          <Field
            label="Group objective"
            hint={
              options.data.plan
                ? `From ${options.data.plan.name}.`
                : 'The group has no plan yet.'
            }
          >
            {(c) => (
              <Select
                {...c}
                value={choice}
                onChange={(e) => setChoice(e.target.value)}
              >
                <option value="">Not linked</option>
                {groupOptions(options.data)}
              </Select>
            )}
          </Field>
        )}
      </div>
    </Dialog>
  );
}

/** Each top-level element as a group, with itself and everything under it. */
function groupOptions(data: GroupObjectives) {
  const tops = data.elements.filter((e) => e.depth === 1);
  const under = (id: string): GroupObjectives['elements'] => {
    const children = data.elements.filter((e) => e.parentId === id);
    return children.flatMap((child) => [child, ...under(child.id)]);
  };
  return tops.map((top) => (
    <optgroup key={top.id} label={`${top.code} ${top.title}`}>
      <option value={top.id}>
        {top.code} {top.title} ({top.levelLabel.toLowerCase()})
      </option>
      {under(top.id).map((e) => (
        <option key={e.id} value={e.id}>
          {'\u00a0\u00a0'.repeat(e.depth - 1)}
          {e.code} {e.title}
        </option>
      ))}
    </optgroup>
  ));
}

/**
 * In a parent: how each subsidiary's linked objectives are doing (slice
 * 56c). Shown to those who oversee the group.
 */
export function AcrossTheGroup({ element }: { element: ElementDetail }) {
  const rows = element.groupContributions;
  if (rows === null) return null;
  return (
    <section aria-labelledby="across-group-title" className="mt-8">
      <h3 id="across-group-title" className="font-semibold text-ink">
        Across the group
      </h3>
      <p className="mt-1 text-sm text-ink-muted">
        The companies’ own objectives linked to this one. Each company runs its
        own; the scores are theirs.
      </p>
      {rows.length === 0 ? (
        <EmptyState
          className="py-6"
          title="No company has linked to this yet"
          description="A subsidiary’s Strategy Office links its objectives to the group’s on its own strategy map."
        />
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-ink-muted">
                <th scope="col" className="py-2 pr-3 font-medium">
                  Company
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Their objective
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">
                  Execution
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">
                  Impact
                </th>
                <th scope="col" className="py-2 font-medium">
                  Health
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.elementId} className="border-b border-border">
                  <td className="py-2 pr-3 font-medium text-ink">
                    {row.organisationName}
                  </td>
                  <td className="py-2 pr-3">
                    <span className="font-mono text-xs text-ink-muted">
                      {row.code}
                    </span>{' '}
                    {row.title}
                  </td>
                  <td className="tabular py-2 pr-3 text-right">
                    {formatPercent(row.executionScore)}
                  </td>
                  <td className="tabular py-2 pr-3 text-right">
                    {formatPercent(row.impactScore)}
                  </td>
                  <td className="py-2">
                    <HealthBadge health={row.health} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
