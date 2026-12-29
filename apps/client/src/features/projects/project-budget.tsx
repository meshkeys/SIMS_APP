import {
  type BudgetLineView,
  type ProjectBudget,
  ResourceType,
  type ResourceView,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  Check,
  FileSpreadsheet,
  PackageCheck,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Meter } from '@/components/ui/meter';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { errorMessage } from '@/lib/api/errors';
import { apiKey, useApiMutation, useApiQuery } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import { formatDate, formatMoney } from '@/lib/format';
import { RESOURCE_STATUS, RESOURCE_TYPE } from './labels';

/** Keeps the budget, the project and the list in step after a change. */
function useApplyBudget(projectId: string) {
  const queryClient = useQueryClient();
  return async (budget: ProjectBudget) => {
    queryClient.setQueryData(
      apiKey('getProjectBudget', { params: { id: projectId } }),
      budget,
    );
    await queryClient.invalidateQueries({ queryKey: ['listProjects'] });
    await queryClient.invalidateQueries({ queryKey: ['getProject'] });
  };
}

const amount = (text: string) =>
  text.trim() === '' ? null : Number(text.replace(/[,\s]/g, ''));

/**
 * The project's budget lines and the resources it needs (ADR-048): the owner
 * keeps the budget and records spend; the owner and workstream leads request
 * resources; the project's approver or the MD/CEO decides them (ADR-079);
 * the requester marks them secured.
 */
export function ProjectBudgetSection({ projectId }: { projectId: string }) {
  const budget = useApiQuery('getProjectBudget', {
    params: { id: projectId },
  });
  return (
    <section aria-labelledby="budget" className="flex flex-col gap-4">
      {budget.isPending ? (
        <Skeleton className="h-48" />
      ) : budget.isError ? (
        <Card>
          <ErrorState
            error={budget.error}
            onRetry={() => void budget.refetch()}
            title="The budget could not be loaded"
          />
        </Card>
      ) : (
        <Budget budget={budget.data} />
      )}
    </section>
  );
}

type LineDialog = { line: BudgetLineView | null } | null;
type ResourceDialog = { resource: ResourceView | null } | null;

function Budget({ budget }: { budget: ProjectBudget }) {
  const [lineDialog, setLineDialog] = useState<LineDialog>(null);
  const [resourceDialog, setResourceDialog] = useState<ResourceDialog>(null);
  const [deciding, setDeciding] = useState<ResourceView | null>(null);
  const { totals, currency, can } = budget;
  const money = (n: number | null) => formatMoney(n, currency);
  const used =
    totals.budgeted > 0
      ? Math.min(
          100,
          Math.round(
            ((totals.spent + totals.committed) / totals.budgeted) * 100,
          ),
        )
      : null;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="budget" className="text-lg font-semibold text-ink">
            Budget &amp; resources
          </h2>
          <p className="text-sm text-ink-muted">
            What the project may spend, what it has spent, and what it still
            needs. The project’s approver decides each resource request, or the
            MD/CEO above the approver’s limit.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can.editBudget && (
            <Link
              to="/projects/$id/budget-bulk"
              params={{ id: budget.project.id }}
              className="inline-flex h-10 items-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-muted"
            >
              <FileSpreadsheet aria-hidden="true" className="size-4" />
              Upload budget sheet
            </Link>
          )}
          {can.editBudget && (
            <Button
              variant="secondary"
              onClick={() => setLineDialog({ line: null })}
            >
              <Plus aria-hidden="true" />
              Add budget line
            </Button>
          )}
          {can.request && (
            <Button onClick={() => setResourceDialog({ resource: null })}>
              <Plus aria-hidden="true" />
              Request a resource
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Tile label="Budgeted" value={money(totals.budgeted)} />
        <Tile label="Spent" value={money(totals.spent)} />
        <Tile
          label="Committed"
          value={money(totals.committed)}
          hint="Approved, not yet secured"
        />
        <Tile
          label="Remaining"
          value={money(totals.remaining)}
          tone={totals.overBudget ? 'danger' : undefined}
          hint={totals.overBudget ? 'Over budget' : undefined}
        />
        <Tile
          label="Waiting for approval"
          value={money(totals.awaitingDecision)}
        />
      </div>
      {totals.budgeted > 0 && (
        <Meter
          value={used}
          label="Budget used: spent and committed"
          tone={totals.overBudget ? 'danger' : 'impact'}
        />
      )}
      {totals.overBudget && (
        <Alert tone="danger">
          Spent and committed together come to more than the budget. Raise the
          budget or decline some requests.
        </Alert>
      )}

      <Card>
        <CardBody className="flex flex-col gap-3">
          <h3 className="font-semibold text-ink">Budget lines</h3>
          {budget.lines.length === 0 ? (
            <EmptyState
              title="No budget yet"
              description={
                can.editBudget
                  ? 'Add a line per category (Staffing, Technology, Premises…), or upload them from one sheet.'
                  : 'The project’s owner sets the budget.'
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] text-left text-sm">
                <thead className="border-b border-border text-xs tracking-wide text-ink-muted uppercase">
                  <tr>
                    {[
                      'Category',
                      'Budgeted',
                      'Spent',
                      'Committed',
                      'Remaining',
                      '',
                    ].map((h, i) => (
                      <th
                        key={h || i}
                        scope="col"
                        className={cn(
                          'py-2 pr-3 font-medium',
                          i > 0 && i < 5 && 'text-right',
                        )}
                      >
                        {h || <span className="sr-only">Actions</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {budget.lines.map((line) => (
                    <tr key={line.id}>
                      <td className="py-2 pr-3 text-ink">
                        <span className="font-medium">{line.category}</span>
                        {line.description && (
                          <span className="block text-xs text-ink-muted">
                            {line.description}
                          </span>
                        )}
                      </td>
                      <td className="tabular py-2 pr-3 text-right">
                        {money(line.budgeted)}
                      </td>
                      <td className="tabular py-2 pr-3 text-right">
                        {money(line.spent)}
                      </td>
                      <td className="tabular py-2 pr-3 text-right">
                        {money(line.committed)}
                      </td>
                      <td
                        className={cn(
                          'tabular py-2 pr-3 text-right',
                          line.overBudget && 'font-semibold text-danger',
                        )}
                      >
                        {money(line.remaining)}
                      </td>
                      <td className="py-2 text-right">
                        {can.editBudget && (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Edit ${line.category}`}
                            onClick={() => setLineDialog({ line })}
                          >
                            <Pencil aria-hidden="true" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardBody className="flex flex-col gap-3">
          <h3 className="font-semibold text-ink">Resources needed</h3>
          {budget.resources.length === 0 ? (
            <EmptyState
              title="No resources requested"
              description={
                can.request
                  ? 'Request the people, equipment, software, funding or space the project needs. The project’s approver decides each one, or the MD/CEO above the approver’s limit.'
                  : 'The project’s owner and workstream leads request what the project needs.'
              }
            />
          ) : (
            <ul className="divide-y divide-border">
              {budget.resources.map((resource) => (
                <ResourceRow
                  key={resource.id}
                  budget={budget}
                  resource={resource}
                  onEdit={() => setResourceDialog({ resource })}
                  onDecide={() => setDeciding(resource)}
                />
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      {lineDialog && (
        <BudgetLineDialog
          budget={budget}
          line={lineDialog.line}
          onClose={() => setLineDialog(null)}
        />
      )}
      {resourceDialog && (
        <ResourceDialog
          budget={budget}
          resource={resourceDialog.resource}
          onClose={() => setResourceDialog(null)}
        />
      )}
      {deciding && (
        <DecisionDialog
          budget={budget}
          resource={deciding}
          onClose={() => setDeciding(null)}
        />
      )}
    </>
  );
}

function Tile({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'danger';
}) {
  return (
    <div className="rounded-card border border-border bg-surface p-4 shadow-card">
      <p className="text-xs tracking-wide text-ink-muted uppercase">{label}</p>
      <p
        className={cn(
          'tabular mt-1 text-xl font-semibold text-ink',
          tone === 'danger' && 'text-danger',
        )}
      >
        {value}
      </p>
      {hint && (
        <p
          className={cn(
            'mt-0.5 text-xs text-ink-muted',
            tone === 'danger' && 'text-danger',
          )}
        >
          {hint}
        </p>
      )}
    </div>
  );
}

function ResourceRow({
  budget,
  resource,
  onEdit,
  onDecide,
}: {
  budget: ProjectBudget;
  resource: ResourceView;
  onEdit: () => void;
  onDecide: () => void;
}) {
  const apply = useApplyBudget(budget.project.id);
  const secure = useApiMutation('secureResource', { onSuccess: apply });
  const status = RESOURCE_STATUS[resource.status];
  const facts = [
    RESOURCE_TYPE[resource.type],
    resource.quantity > 1 ? `× ${resource.quantity}` : null,
    resource.estimatedCost !== null
      ? formatMoney(resource.estimatedCost, budget.currency)
      : null,
    resource.workstream?.name ?? null,
    resource.budgetLine ? `from ${resource.budgetLine.category}` : null,
  ].filter(Boolean);
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <p className="font-medium text-ink">{resource.name}</p>
        <p className="text-sm text-ink-muted">{facts.join(' · ')}</p>
        <p
          className={cn(
            'text-xs text-ink-muted',
            resource.late && 'font-medium text-danger',
          )}
        >
          {resource.neededBy
            ? `Needed by ${formatDate(resource.neededBy)}${resource.late ? ' · late' : ''} · `
            : ''}
          Requested by {resource.requestedBy?.name ?? 'someone who left'}
        </p>
        {resource.justification && (
          <p className="mt-1 text-sm text-ink">{resource.justification}</p>
        )}
        {resource.status === 'REQUESTED' && (
          <p className="mt-1 text-xs text-ink-muted">
            <span className="font-medium text-ink">
              Goes to {resource.decider.label}
            </span>
            {resource.decider.reason ? ` · ${resource.decider.reason}` : ''}
          </p>
        )}
        {resource.decisionNote && (
          <p className="mt-1 text-sm text-ink-muted italic">
            {resource.decidedBy?.name ?? 'Decided'}: {resource.decisionNote}
          </p>
        )}
        {secure.error && (
          <Alert tone="danger" className="mt-2">
            {errorMessage(secure.error)}
          </Alert>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Badge tone={status.tone}>{status.label}</Badge>
        {resource.can.decide && (
          <Button size="sm" onClick={onDecide}>
            Decide
          </Button>
        )}
        {resource.can.secure && (
          <Button
            size="sm"
            variant="secondary"
            loading={secure.isPending}
            onClick={() => secure.mutate({ params: { id: resource.id } })}
          >
            {!secure.isPending && <PackageCheck aria-hidden="true" />}
            Mark secured
          </Button>
        )}
        {(resource.can.edit || resource.can.remove) && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Change ${resource.name}`}
            onClick={onEdit}
          >
            <Pencil aria-hidden="true" />
          </Button>
        )}
      </div>
    </li>
  );
}

function BudgetLineDialog({
  budget,
  line,
  onClose,
}: {
  budget: ProjectBudget;
  line: BudgetLineView | null;
  onClose: () => void;
}) {
  const apply = useApplyBudget(budget.project.id);
  const done = async (next: ProjectBudget) => {
    await apply(next);
    onClose();
  };
  const add = useApiMutation('addBudgetLine', { onSuccess: done });
  const save = useApiMutation('updateBudgetLine', { onSuccess: done });
  const remove = useApiMutation('deleteBudgetLine', { onSuccess: done });
  const [category, setCategory] = useState(line?.category ?? '');
  const [description, setDescription] = useState(line?.description ?? '');
  const [budgeted, setBudgeted] = useState(line ? String(line.budgeted) : '');
  const [spent, setSpent] = useState(line ? String(line.spent) : '0');
  const [problem, setProblem] = useState<string | null>(null);
  const error = add.error ?? save.error ?? remove.error;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const b = amount(budgeted);
    const s = amount(spent) ?? 0;
    if (b === null || Number.isNaN(b) || Number.isNaN(s) || b < 0 || s < 0) {
      setProblem('Give the amounts as numbers, 0 or more.');
      return;
    }
    setProblem(null);
    const body = {
      category,
      description: description || null,
      budgeted: b,
      spent: s,
    };
    if (line) save.mutate({ params: { id: line.id }, body });
    else add.mutate({ params: { id: budget.project.id }, body });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={line ? `Budget line: ${line.category}` : 'New budget line'}
      description={
        line?.resources
          ? 'Removing this line keeps its resources; they are just no longer linked to a budget.'
          : undefined
      }
      footer={
        <>
          {line && (
            <Button
              variant="ghost"
              className="mr-auto text-danger"
              loading={remove.isPending}
              onClick={() => remove.mutate({ params: { id: line.id } })}
            >
              <Trash2 aria-hidden="true" />
              Remove line
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="budget-line"
            loading={add.isPending || save.isPending}
          >
            {line ? 'Save' : 'Add line'}
          </Button>
        </>
      }
    >
      <form
        id="budget-line"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        {(problem || error) && (
          <Alert tone="danger">{problem ?? errorMessage(error)}</Alert>
        )}
        <Field label="Category" required hint="e.g. Staffing, Technology">
          {(c) => (
            <Input
              {...c}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Budgeted (${budget.currency})`} required>
            {(c) => (
              <Input
                {...c}
                inputMode="decimal"
                value={budgeted}
                onChange={(e) => setBudgeted(e.target.value)}
              />
            )}
          </Field>
          <Field label={`Spent so far (${budget.currency})`}>
            {(c) => (
              <Input
                {...c}
                inputMode="decimal"
                value={spent}
                onChange={(e) => setSpent(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label="Notes">
          {(c) => (
            <Textarea
              {...c}
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

function ResourceDialog({
  budget,
  resource,
  onClose,
}: {
  budget: ProjectBudget;
  resource: ResourceView | null;
  onClose: () => void;
}) {
  const apply = useApplyBudget(budget.project.id);
  const done = async (next: ProjectBudget) => {
    await apply(next);
    onClose();
  };
  const add = useApiMutation('requestResource', { onSuccess: done });
  const save = useApiMutation('updateResource', { onSuccess: done });
  const remove = useApiMutation('deleteResource', { onSuccess: done });
  const editable = !resource || resource.can.edit;
  const [name, setName] = useState(resource?.name ?? '');
  const [type, setType] = useState<ResourceType>(
    resource?.type ?? ResourceType.EQUIPMENT,
  );
  const [quantity, setQuantity] = useState(String(resource?.quantity ?? 1));
  const [cost, setCost] = useState(
    resource?.estimatedCost != null ? String(resource.estimatedCost) : '',
  );
  const [neededBy, setNeededBy] = useState(resource?.neededBy ?? '');
  const [justification, setJustification] = useState(
    resource?.justification ?? '',
  );
  // A lead may only request for their own workstream; the owner for any or none.
  const [workstreamId, setWorkstreamId] = useState(
    resource?.workstream?.id ??
      (budget.can.editBudget ? '' : (budget.workstreams[0]?.id ?? '')),
  );
  const [budgetLineId, setBudgetLineId] = useState(
    resource?.budgetLine?.id ?? '',
  );
  const [problem, setProblem] = useState<string | null>(null);
  const error = add.error ?? save.error ?? remove.error;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const q = Number(quantity);
    const c = amount(cost);
    if (!Number.isInteger(q) || q < 1) {
      setProblem('Give the quantity as a whole number, 1 or more.');
      return;
    }
    if (c !== null && (Number.isNaN(c) || c < 0)) {
      setProblem('Give the cost as a number, 0 or more.');
      return;
    }
    setProblem(null);
    const body = {
      name,
      type,
      quantity: q,
      estimatedCost: c,
      neededBy: neededBy || null,
      justification: justification || null,
      workstreamId: workstreamId || null,
      budgetLineId: budgetLineId || null,
    };
    if (resource) save.mutate({ params: { id: resource.id }, body });
    else add.mutate({ params: { id: budget.project.id }, body });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={resource ? resource.name : 'Request a resource'}
      description={
        resource && !editable
          ? 'This request has been decided, so it can no longer be changed.'
          : 'The project’s approver decides it, or the MD/CEO above the approver’s limit.'
      }
      footer={
        <>
          {resource?.can.remove && (
            <Button
              variant="ghost"
              className="mr-auto text-danger"
              loading={remove.isPending}
              onClick={() => remove.mutate({ params: { id: resource.id } })}
            >
              <Trash2 aria-hidden="true" />
              {resource.status === 'DECLINED' ? 'Remove' : 'Withdraw request'}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {editable ? 'Cancel' : 'Close'}
          </Button>
          {editable && (
            <Button
              type="submit"
              form="project-resource"
              loading={add.isPending || save.isPending}
            >
              {resource ? 'Save' : 'Send request'}
            </Button>
          )}
        </>
      }
    >
      <form
        id="project-resource"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        {(problem || error) && (
          <Alert tone="danger">{problem ?? errorMessage(error)}</Alert>
        )}
        <fieldset disabled={!editable} className="flex flex-col gap-4">
          <Field label="What is needed" required>
            {(c) => (
              <Input
                {...c}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Type">
              {(c) => (
                <Select
                  {...c}
                  value={type}
                  onChange={(e) => setType(e.target.value as ResourceType)}
                >
                  {Object.values(ResourceType).map((t) => (
                    <option key={t} value={t}>
                      {RESOURCE_TYPE[t]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Quantity">
              {(c) => (
                <Input
                  {...c}
                  inputMode="numeric"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
              )}
            </Field>
            <Field label={`Total cost (${budget.currency})`}>
              {(c) => (
                <Input
                  {...c}
                  inputMode="decimal"
                  value={cost}
                  onChange={(e) => setCost(e.target.value)}
                />
              )}
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Needed by">
              {(c) => (
                <Input
                  {...c}
                  type="date"
                  value={neededBy}
                  onChange={(e) => setNeededBy(e.target.value)}
                />
              )}
            </Field>
            <Field label="For workstream">
              {(c) => (
                <Select
                  {...c}
                  value={workstreamId}
                  onChange={(e) => setWorkstreamId(e.target.value)}
                >
                  {budget.can.editBudget && (
                    <option value="">The whole project</option>
                  )}
                  {budget.workstreams.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          {budget.lines.length > 0 && (
            <Field label="Paid from budget line">
              {(c) => (
                <Select
                  {...c}
                  value={budgetLineId}
                  onChange={(e) => setBudgetLineId(e.target.value)}
                >
                  <option value="">Not decided</option>
                  {budget.lines.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.category}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          <Field label="Why it is needed">
            {(c) => (
              <Textarea
                {...c}
                rows={2}
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
              />
            )}
          </Field>
        </fieldset>
      </form>
    </Dialog>
  );
}

function DecisionDialog({
  budget,
  resource,
  onClose,
}: {
  budget: ProjectBudget;
  resource: ResourceView;
  onClose: () => void;
}) {
  const apply = useApplyBudget(budget.project.id);
  const decide = useApiMutation('decideResource', {
    onSuccess: async (next) => {
      await apply(next);
      onClose();
    },
  });
  const [note, setNote] = useState('');
  const send = (decision: 'APPROVED' | 'DECLINED') =>
    decide.mutate({
      params: { id: resource.id },
      body: { decision, note: note || null },
    });
  const cost =
    resource.estimatedCost !== null
      ? formatMoney(resource.estimatedCost, budget.currency)
      : 'no cost given';
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Decide: ${resource.name}`}
      description={`${RESOURCE_TYPE[resource.type]} · ${cost} · requested by ${resource.requestedBy?.name ?? 'someone who left'}. Remaining budget: ${formatMoney(budget.totals.remaining, budget.currency)}.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={
              decide.isPending && decide.variables?.body.decision === 'DECLINED'
            }
            onClick={() => send('DECLINED')}
          >
            <X aria-hidden="true" />
            Decline
          </Button>
          <Button
            loading={
              decide.isPending && decide.variables?.body.decision === 'APPROVED'
            }
            onClick={() => send('APPROVED')}
          >
            <Check aria-hidden="true" />
            Approve
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {decide.error && (
          <Alert tone="danger">{errorMessage(decide.error)}</Alert>
        )}
        {resource.justification && (
          <p className="text-sm text-ink">{resource.justification}</p>
        )}
        <Field label="Note for the requester" hint="Optional">
          {(c) => (
            <Textarea
              {...c}
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}
