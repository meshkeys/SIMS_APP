import { zodResolver } from '@hookform/resolvers/zod';
import {
  type CreateInitiativeInput,
  createInitiativeSchema,
  type MapElement,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import {
  Controller,
  type FieldPath,
  FormProvider,
  useForm,
  useWatch,
} from 'react-hook-form';
import type { z } from 'zod';
import { useSession } from '@/auth/use-auth';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardBody } from '@/components/ui/card';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { BackLink } from '@/components/ui/back-link';
import { PageHeader } from '@/components/ui/page-header';
import { PeoplePicker } from '@/components/ui/people-picker';
import { inviteeValue, splitPerson } from '@/lib/assignee';
import { ObjectivesEditor } from './objectives-editor';
import { ErrorState, Skeleton } from '@/components/ui/states';
import { errorMessage } from '@/lib/api/errors';
import { useApiMutation, useApiQuery } from '@/lib/api/query';

type FormInput = z.input<typeof createInitiativeSchema>;

const route = getRouteApi('/app/initiatives/new');

/** Blank optional inputs mean "not given". */
const blankToUndefined = (v: unknown) =>
  typeof v === 'string' && v.trim() === '' ? undefined : v;
const blankToNull = (v: unknown) =>
  typeof v === 'string' && v.trim() === '' ? null : v;
const numberOrNull = (v: unknown) =>
  typeof v === 'string' && v.trim() === '' ? null : Number(v);

/**
 * "Add initiative": what it is, what it delivers, who is accountable and when.
 * There is no approval step (ADR-038): it starts as a draft that its owner
 * plans and starts, marked "to be reviewed" until the Strategy Office looks.
 */
export function ProposePage() {
  const { objective } = route.useSearch();
  const session = useSession();
  const map = useApiQuery('getCurrentStrategyMap', {});
  const departments = useApiQuery('listDepartments', {});
  const isOffice = session.membership.roles.some(
    (r) => r === 'STRATEGY_OFFICE' || r === 'SYSTEM_ADMIN',
  );

  if (map.isPending) {
    return (
      <div className="flex flex-col gap-4">
        <output className="sr-only">Loading…</output>
        <Skeleton className="h-8 w-80" />
        <Skeleton className="h-96" />
      </div>
    );
  }
  if (map.isError) {
    return <ErrorState error={map.error} onRetry={() => void map.refetch()} />;
  }
  return (
    <ProposeForm
      elements={map.data.elements}
      objectiveId={
        map.data.elements.some((e) => e.id === objective)
          ? objective
          : undefined
      }
      levelLabels={map.data.levels.map((l) => l.label)}
      departments={departments.data ?? []}
      isOffice={isOffice}
      currency={session.organisation.currency}
    />
  );
}

function ProposeForm({
  elements,
  objectiveId,
  levelLabels,
  departments,
  isOffice,
  currency,
}: {
  elements: MapElement[];
  /** Start with this objective as the primary one. */
  objectiveId?: string;
  levelLabels: string[];
  departments: { id: string; name: string }[];
  isOffice: boolean;
  currency: string;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const methods = useForm<FormInput, unknown, CreateInitiativeInput>({
    resolver: zodResolver(createInitiativeSchema),
    defaultValues: {
      title: '',
      objectives: [
        { elementId: objectiveId ?? '', weight: 100, isPrimary: true },
      ],
      ownerId: null,
      ownerInvitationId: null,
      sponsorId: null,
      benefitsOwnerId: null,
      departmentId: null,
      priority: 2,
      isSensitive: false,
      baselineStart: null,
      baselineEnd: null,
      baselineBudget: null,
    },
  });
  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors },
  } = methods;
  const ownerInvitationId = useWatch({ control, name: 'ownerInvitationId' });

  const create = useApiMutation('createInitiative', {
    onSuccess: async (initiative) => {
      await queryClient.invalidateQueries();
      await navigate({
        to: '/initiatives',
        search: { tab: 'pipeline' },
        state: {
          notice: initiative.review
            ? `${initiative.code} · ${initiative.title} was added.`
            : `${initiative.code} · ${initiative.title} was added. It shows as to be reviewed until the Strategy Office reviews it; its owner can plan and start it meanwhile.`,
        },
      });
    },
    onError: (error) => {
      // Put the server's field errors next to the fields they belong to.
      for (const [path, message] of Object.entries(error.fieldErrors)) {
        setError(path as FieldPath<FormInput>, { message });
      }
      if (error.code === 'CODE_TAKEN') {
        setError('code', { message: errorMessage(error) });
      }
    },
  });

  const onSubmit = () =>
    handleSubmit((input) =>
      create.mutate({ body: { ...input, status: 'DRAFT' } }),
    )();

  const formError =
    create.error &&
    Object.keys(create.error.fieldErrors).length === 0 &&
    create.error.code !== 'CODE_TAKEN'
      ? errorMessage(create.error)
      : null;
  const objectiveLabel = (
    levelLabels[1] ??
    levelLabels[0] ??
    'Objective'
  ).toLowerCase();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={<BackLink to="/initiatives">Back to initiatives</BackLink>}
        eyebrow="Initiatives"
        title="Add initiative"
        description="Describe what you want to do, which part of the strategy it delivers, who is accountable, and when."
      />

      <FormProvider {...methods}>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void onSubmit();
          }}
          className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
        >
          <div className="flex min-w-0 flex-col gap-6">
            {formError && <Alert tone="danger">{formError}</Alert>}

            <Section number={1} title="Details">
              <Field label="Title" error={errors.title?.message} required>
                {(c) => <Input {...c} {...register('title')} />}
              </Field>
              <Field
                label="Description"
                hint="What will be done, in a few sentences."
                error={errors.description?.message}
              >
                {(c) => (
                  <Textarea
                    {...c}
                    rows={3}
                    {...register('description', { setValueAs: blankToNull })}
                  />
                )}
              </Field>
              <Field
                label="Business case"
                hint="Why it is worth doing: the value it should create and how you will know."
                error={errors.businessCase?.message}
              >
                {(c) => (
                  <Textarea
                    {...c}
                    rows={4}
                    {...register('businessCase', { setValueAs: blankToNull })}
                  />
                )}
              </Field>
              <Field
                label="Scope"
                hint="What is in and out."
                error={errors.scope?.message}
              >
                {(c) => (
                  <Textarea
                    {...c}
                    rows={3}
                    {...register('scope', { setValueAs: blankToNull })}
                  />
                )}
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Priority"
                  hint="1 is the highest."
                  error={errors.priority?.message}
                >
                  {(c) => (
                    <Select
                      {...c}
                      {...register('priority', { valueAsNumber: true })}
                    >
                      {[1, 2, 3, 4, 5].map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field
                  label="Code"
                  hint="Optional — suggested from the primary objective, e.g. DIG-016."
                  error={errors.code?.message}
                >
                  {(c) => (
                    <Input
                      {...c}
                      className="font-mono"
                      {...register('code', { setValueAs: blankToUndefined })}
                    />
                  )}
                </Field>
              </div>
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-primary"
                  {...register('isSensitive')}
                />
                <span>
                  <span className="font-medium text-ink">Restricted</span>
                  <span className="block text-ink-muted">
                    Only the Strategy Office, its owner, sponsor and benefits
                    owner can see it.
                  </span>
                </span>
              </label>
            </Section>

            <Section
              number={2}
              title="Strategic fit"
              description={`Which ${objectiveLabel}s it delivers, and how much of each. Mark the one it mainly serves as primary.`}
            >
              <ObjectivesEditor elements={elements} levelLabels={levelLabels} />
            </Section>

            <Section number={3} title="People">
              <div className="grid gap-4 sm:grid-cols-2">
                <Controller
                  control={control}
                  name="ownerId"
                  render={({ field, fieldState }) => (
                    <PeoplePicker
                      label="Owner"
                      includeInvited
                      hint={`${
                        isOffice
                          ? 'Accountable for delivery. Can be assigned later.'
                          : 'Leave empty to own it yourself.'
                      } Someone invited but not joined yet is emailed and owns it once they join.`}
                      value={
                        field.value ??
                        (ownerInvitationId
                          ? inviteeValue(ownerInvitationId)
                          : null)
                      }
                      onChange={(value) => {
                        const person = splitPerson(value);
                        field.onChange(person.memberId);
                        setValue('ownerInvitationId', person.invitationId);
                      }}
                      error={
                        fieldState.error?.message ??
                        errors.ownerInvitationId?.message
                      }
                    />
                  )}
                />
                <Controller
                  control={control}
                  name="sponsorId"
                  render={({ field, fieldState }) => (
                    <PeoplePicker
                      label="Executive sponsor"
                      onlyRole="EXECUTIVE_SPONSOR"
                      hint="Champions it and confirms progress."
                      value={field.value ?? null}
                      onChange={field.onChange}
                      error={fieldState.error?.message}
                    />
                  )}
                />
                <Controller
                  control={control}
                  name="benefitsOwnerId"
                  render={({ field, fieldState }) => (
                    <PeoplePicker
                      label="Benefits owner"
                      hint="Answers for the value after delivery."
                      value={field.value ?? null}
                      onChange={field.onChange}
                      error={fieldState.error?.message}
                    />
                  )}
                />
                <Field label="Department" error={errors.departmentId?.message}>
                  {(c) => (
                    <Select
                      {...c}
                      {...register('departmentId', { setValueAs: blankToNull })}
                    >
                      <option value="">None</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              </div>
            </Section>

            <Section
              number={4}
              title="Baseline and budget"
              description="The plan it will be measured against. It locks when the initiative starts; later changes go through a change request."
            >
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Start" error={errors.baselineStart?.message}>
                  {(c) => (
                    <Input
                      {...c}
                      type="date"
                      {...register('baselineStart', {
                        setValueAs: blankToNull,
                      })}
                    />
                  )}
                </Field>
                <Field label="End" error={errors.baselineEnd?.message}>
                  {(c) => (
                    <Input
                      {...c}
                      type="date"
                      {...register('baselineEnd', { setValueAs: blankToNull })}
                    />
                  )}
                </Field>
                <Field
                  label={`Budget (${currency})`}
                  error={errors.baselineBudget?.message}
                >
                  {(c) => (
                    <Input
                      {...c}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      {...register('baselineBudget', {
                        setValueAs: numberOrNull,
                      })}
                    />
                  )}
                </Field>
              </div>
            </Section>

            <div className="flex flex-wrap justify-end gap-2">
              <Button type="submit" loading={create.isPending}>
                Add initiative
              </Button>
            </div>
          </div>

          <aside className="flex flex-col gap-4">
            <Card>
              <CardBody>
                <h2 className="font-semibold text-ink">What happens next</h2>
                <ol className="mt-3 flex flex-col gap-3 text-sm text-ink">
                  <li>
                    <span className="font-medium">Its owner plans it</span>
                    <span className="block text-ink-muted">
                      with milestones and tasks, and starts delivery when it is
                      ready. No approval is needed.
                    </span>
                  </li>
                  <li>
                    <span className="font-medium">
                      The Strategy Office reviews it
                    </span>
                    <span className="block text-ink-muted">
                      Until then it is marked “To be reviewed”; work goes ahead
                      meanwhile.
                    </span>
                  </li>
                  <li>
                    <span className="font-medium">From then on,</span>
                    <span className="block text-ink-muted">
                      its owner reports progress every month.
                    </span>
                  </li>
                </ol>
              </CardBody>
            </Card>
          </aside>
        </form>
      </FormProvider>
    </div>
  );
}

function Section({
  number,
  title,
  description,
  children,
}: {
  number: number;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const id = `section-${number}`;
  return (
    <Card aria-labelledby={id}>
      <CardBody className="flex flex-col gap-4">
        <header>
          <h2 id={id} className="text-base font-semibold text-ink">
            {number} · {title}
          </h2>
          {description && (
            <p className="mt-1 text-sm text-ink-muted">{description}</p>
          )}
        </header>
        {children}
      </CardBody>
    </Card>
  );
}
