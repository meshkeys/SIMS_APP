import { zodResolver } from '@hookform/resolvers/zod';
import {
  type CreateSubsidiaryInput,
  createSubsidiarySchema,
  type GroupCompany,
  type GroupPerson,
  GROUP_ROLE_LABELS,
  GROUP_ROLE_NOTES,
  type GroupRole,
  type GroupView,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Building2, Plus, Users } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { type FieldPath, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/form';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { apiKey, useApiMutation, useApiQuery } from '@/lib/api/query';
import { formatDate } from '@/lib/format';
import {
  CURRENCIES,
  currencyLabel,
  defaultTimeZone,
  SECTORS,
  TIME_ZONES,
  timeZoneLabel,
} from '@/lib/locale-options';

const GROUP_ROLES = Object.keys(GROUP_ROLE_LABELS) as GroupRole[];

const STATUS_BADGE: Record<
  GroupCompany['status'],
  { label: string; tone: 'success' | 'warning' | 'neutral' }
> = {
  ONBOARDING: { label: 'Being set up', tone: 'warning' },
  ACTIVE: { label: 'Active', tone: 'success' },
  SUSPENDED: { label: 'Suspended', tone: 'neutral' },
  CLOSED: { label: 'Closed', tone: 'neutral' },
};

/**
 * Administration → Group of companies (ADR-069). A parent adds its
 * subsidiaries and chooses who in the group may look into them; a
 * subsidiary sees its parent and who from the group can see it.
 */
export function GroupSection() {
  const group = useApiQuery('getGroup', {});
  if (group.isPending) {
    return (
      <>
        <output className="sr-only">Loading the group…</output>
        <Skeleton className="h-80" />
      </>
    );
  }
  if (group.isError) {
    return (
      <Card>
        <ErrorState error={group.error} onRetry={() => void group.refetch()} />
      </Card>
    );
  }
  const view = group.data;
  if (view.kind === 'SUBSIDIARY') return <ParentCard view={view} />;
  return (
    <>
      <SubsidiariesCard view={view} />
      <OversightCard view={view} />
    </>
  );
}

type ParentView = Extract<GroupView, { kind: 'PARENT' }>;
type SubsidiaryView = Extract<GroupView, { kind: 'SUBSIDIARY' }>;

function SubsidiariesCard({ view }: { view: ParentView }) {
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  return (
    <Card aria-labelledby="subsidiaries-title">
      <CardHeader
        titleId="subsidiaries-title"
        title="Subsidiaries"
        description="Companies in your group. Each runs its own strategy and work in SIMS; it never sees the others."
        action={
          <Button
            onClick={() => {
              setAdded(null);
              setAdding(true);
            }}
          >
            <Plus aria-hidden="true" />
            Add a company
          </Button>
        }
      />
      <CardBody className="flex flex-col gap-4">
        {added && <Alert tone="success">{added}</Alert>}
        {view.subsidiaries.length === 0 ? (
          <EmptyState
            icon={<Building2 />}
            title="No subsidiaries yet"
            description="Add a company and SIMS invites its first administrator to set it up."
          />
        ) : (
          <ul className="divide-y divide-border">
            {view.subsidiaries.map((company) => {
              const badge = STATUS_BADGE[company.status];
              return (
                <li
                  key={company.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3"
                >
                  <span>
                    <span className="block font-medium text-ink">
                      {company.name}
                    </span>
                    <span className="block text-xs text-ink-muted">
                      Added {formatDate(company.createdAt.slice(0, 10))}
                    </span>
                  </span>
                  <Badge tone={badge.tone}>{badge.label}</Badge>
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
      {adding && (
        <AddCompanyDialog
          onClose={() => setAdding(false)}
          onAdded={(message) => {
            setAdding(false);
            setAdded(message);
          }}
        />
      )}
    </Card>
  );
}

type CompanyForm = z.input<typeof createSubsidiarySchema>;

/** Blank optional fields are left out rather than sent empty. */
const optional = (value: string) => (value.trim() === '' ? undefined : value);

function AddCompanyDialog({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<CompanyForm, unknown, CreateSubsidiaryInput>({
    resolver: zodResolver(createSubsidiarySchema),
    defaultValues: {
      organisationName: '',
      sector: 'PRIVATE',
      country: '',
      currency: 'NGN',
      timezone: defaultTimeZone(),
      adminName: '',
      adminEmail: '',
    },
  });
  const create = useApiMutation('createSubsidiary', {
    onSuccess: (created, { body }) => {
      queryClient.setQueryData(apiKey('getGroup', {}), created.group);
      // The licence counts companies and places.
      void queryClient.invalidateQueries({
        queryKey: apiKey('getLicence', {}),
      });
      onAdded(
        created.emailDelivered
          ? `${created.subsidiary.name} was added. ${body.adminName} has been emailed an invitation to set it up.`
          : `${created.subsidiary.name} was added, but the invitation email to ${body.adminName} could not be sent. Ask whoever runs your SIMS to check its email settings.`,
      );
    },
    onError: (error) => {
      if (error instanceof ApiError && Object.keys(error.fieldErrors).length) {
        for (const [path, message] of Object.entries(error.fieldErrors)) {
          setError(path as FieldPath<CompanyForm>, { message });
        }
      } else {
        setFormError(errorMessage(error));
      }
    },
  });

  const onSubmit = handleSubmit((body) => {
    setFormError(null);
    create.mutate({ body });
  });

  const formId = 'add-company-form';
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Add a company"
      description="It joins your group as a subsidiary. Its first administrator is invited by email to finish setting it up, as a new company would."
      className="max-w-2xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={create.isPending}>
            Add company
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={onSubmit}
        className="flex flex-col gap-6"
      >
        {formError && <Alert tone="danger">{formError}</Alert>}
        <fieldset className="flex flex-col gap-4">
          <legend className="mb-3 text-sm font-semibold text-ink">
            The company
          </legend>
          <Field
            label="Company name"
            error={errors.organisationName?.message}
            required
          >
            {(control) => (
              <Input
                {...control}
                autoComplete="off"
                {...register('organisationName')}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Sector" error={errors.sector?.message} required>
              {(control) => (
                <Select {...control} {...register('sector')}>
                  {SECTORS.map((sector) => (
                    <option key={sector.value} value={sector.value}>
                      {sector.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field
              label="Country"
              hint="Two-letter code, e.g. NG or KE"
              error={errors.country?.message}
              required
            >
              {(control) => (
                <Input
                  {...control}
                  maxLength={2}
                  className="uppercase"
                  {...register('country')}
                />
              )}
            </Field>
            <Field label="Currency" error={errors.currency?.message} required>
              {(control) => (
                <Select {...control} {...register('currency')}>
                  {CURRENCIES.map((code) => (
                    <option key={code} value={code}>
                      {currencyLabel(code)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Time zone" error={errors.timezone?.message} required>
              {(control) => (
                <Select {...control} {...register('timezone')}>
                  {TIME_ZONES.map((zone) => (
                    <option key={zone} value={zone}>
                      {timeZoneLabel(zone)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-4">
          <legend className="mb-3 text-sm font-semibold text-ink">
            Its first administrator
          </legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" error={errors.adminName?.message} required>
              {(control) => (
                <Input
                  {...control}
                  autoComplete="off"
                  {...register('adminName')}
                />
              )}
            </Field>
            <Field label="Job title" error={errors.adminJobTitle?.message}>
              {(control) => (
                <Input
                  {...control}
                  autoComplete="off"
                  {...register('adminJobTitle', { setValueAs: optional })}
                />
              )}
            </Field>
          </div>
          <Field
            label="Work email"
            hint="They become the company’s system administrator and Strategy Office, and invite its people."
            error={errors.adminEmail?.message}
            required
          >
            {(control) => (
              <Input
                {...control}
                type="email"
                inputMode="email"
                autoComplete="off"
                {...register('adminEmail')}
              />
            )}
          </Field>
        </fieldset>
      </form>
    </Dialog>
  );
}

function OversightCard({ view }: { view: ParentView }) {
  const queryClient = useQueryClient();
  const [candidate, setCandidate] = useState('');
  const [role, setRole] = useState<GroupRole>('GROUP_EXECUTIVE');
  const [done, setDone] = useState<string | null>(null);
  const setGroupRole = useApiMutation('setGroupRole', {
    onSuccess: (updated) => {
      queryClient.setQueryData(apiKey('getGroup', {}), updated);
    },
  });
  const change = (
    person: { membershipId: string; name: string },
    groupRole: GroupRole | null,
  ) => {
    setDone(null);
    setGroupRole.mutate(
      { params: { membershipId: person.membershipId }, body: { groupRole } },
      {
        onSuccess: () =>
          setDone(
            groupRole
              ? `${person.name} is now ${GROUP_ROLE_LABELS[groupRole].toLowerCase()}.`
              : `${person.name} no longer sees the subsidiaries.`,
          ),
      },
    );
  };
  const give = (event: FormEvent) => {
    event.preventDefault();
    const person = view.candidates.find((c) => c.membershipId === candidate);
    if (!person) return;
    change(person, role);
    setCandidate('');
  };

  return (
    <Card aria-labelledby="oversight-title">
      <CardHeader
        titleId="oversight-title"
        title="Group oversight"
        description="People here who can look into every subsidiary, from the company switcher. They can see but not change anything there."
      />
      <CardBody className="flex flex-col gap-5">
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {GROUP_ROLES.map((r) => (
            <li key={r} className="rounded-md bg-surface-muted px-3 py-2">
              <span className="block font-medium text-ink">
                {GROUP_ROLE_LABELS[r]}
              </span>
              <span className="block text-xs text-ink-muted">
                {GROUP_ROLE_NOTES[r]}
              </span>
            </li>
          ))}
        </ul>
        {done && <Alert tone="success">{done}</Alert>}
        {setGroupRole.isError && (
          <Alert tone="danger">{errorMessage(setGroupRole.error)}</Alert>
        )}
        {view.oversight.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title="Nobody has a group role yet"
            description="Give one to your MD/CEO, executives or board members so they can follow the subsidiaries."
          />
        ) : (
          <ul
            className="divide-y divide-border"
            aria-label="People with a group role"
          >
            {view.oversight.map((person) => (
              <OversightRow
                key={person.membershipId}
                person={person}
                busy={setGroupRole.isPending}
                onChange={(groupRole) => change(person, groupRole)}
              />
            ))}
          </ul>
        )}
        {view.candidates.length > 0 && (
          <form
            onSubmit={give}
            className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end"
          >
            <Field label="Person" className="flex-1">
              {(control) => (
                <Select
                  {...control}
                  value={candidate}
                  onChange={(e) => setCandidate(e.target.value)}
                >
                  <option value="">Choose someone…</option>
                  {view.candidates.map((c) => (
                    <option key={c.membershipId} value={c.membershipId}>
                      {c.jobTitle ? `${c.name} · ${c.jobTitle}` : c.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Group role">
              {(control) => (
                <Select
                  {...control}
                  value={role}
                  onChange={(e) => setRole(e.target.value as GroupRole)}
                >
                  {GROUP_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {GROUP_ROLE_LABELS[r]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Button
              type="submit"
              disabled={!candidate}
              loading={setGroupRole.isPending}
            >
              Give group role
            </Button>
          </form>
        )}
      </CardBody>
    </Card>
  );
}

function OversightRow({
  person,
  busy,
  onChange,
}: {
  person: GroupPerson;
  busy: boolean;
  onChange: (groupRole: GroupRole | null) => void;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <span className="min-w-0">
        <span className="block font-medium text-ink">{person.name}</span>
        <span className="block text-xs text-ink-muted">
          {person.jobTitle ? `${person.jobTitle} · ` : ''}
          {person.email}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <Select
          aria-label={`Group role for ${person.name}`}
          value={person.groupRole}
          disabled={busy}
          onChange={(e) => onChange(e.target.value as GroupRole)}
          className="w-auto"
        >
          {GROUP_ROLES.map((r) => (
            <option key={r} value={r}>
              {GROUP_ROLE_LABELS[r]}
            </option>
          ))}
        </Select>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => onChange(null)}
        >
          Remove
        </Button>
      </span>
    </li>
  );
}

function ParentCard({ view }: { view: SubsidiaryView }) {
  return (
    <Card aria-labelledby="group-title">
      <CardHeader
        titleId="group-title"
        title="Group of companies"
        description={`This company is a subsidiary of ${view.parent.name}. You run your own strategy and work here; the group can look but not change anything.`}
      />
      <CardBody className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-ink">
          Who from {view.parent.name} can see this company
        </h3>
        {view.viewers.length === 0 ? (
          <p className="text-sm text-ink-muted">
            Nobody yet. {view.parent.name}’s administrator chooses who.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {view.viewers.map((person) => (
              <li
                key={person.membershipId}
                className="flex flex-wrap items-center justify-between gap-2 py-3"
              >
                <span className="min-w-0">
                  <span className="block font-medium text-ink">
                    {person.name}
                  </span>
                  <span className="block text-xs text-ink-muted">
                    {person.jobTitle ? `${person.jobTitle} · ` : ''}
                    {person.email}
                  </span>
                </span>
                <Badge tone="info">{GROUP_ROLE_LABELS[person.groupRole]}</Badge>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-ink-muted">
          {GROUP_ROLE_LABELS.GROUP_EXECUTIVE}:{' '}
          {GROUP_ROLE_NOTES.GROUP_EXECUTIVE.toLowerCase()}.{' '}
          {GROUP_ROLE_LABELS.GROUP_BOARD}:{' '}
          {GROUP_ROLE_NOTES.GROUP_BOARD.toLowerCase()}.
        </p>
      </CardBody>
    </Card>
  );
}
